package app.penlia.chatinsets

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import android.net.Uri
import java.io.File
import java.nio.ByteBuffer

internal fun finalVoiceFile(context: Context, uri: String, maximumMs: Int): Map<String, Any> {
  val input = Uri.parse(uri)
  require(input.scheme == "file" && maximumMs in 1..60_000)
  val raw = File(requireNotNull(input.path)).canonicalFile
  val audio = File(context.cacheDir, "Audio").canonicalFile
  require(raw.parentFile == audio && raw.extension == "m4a" && raw.length() in 1..1_048_576)
  val limit = maximumMs * 1_000L
  val extractor = MediaExtractor()
  try {
    extractor.setDataSource(raw.path)
    require(extractor.trackCount == 1)
    val format = extractor.getTrackFormat(0)
    require(format.getString(MediaFormat.KEY_MIME) == MediaFormat.MIMETYPE_AUDIO_AAC)
    val original = durationUs(raw, format.getLong(MediaFormat.KEY_DURATION))
    // Use the canonical file for validation. Keep the caller's URI when we
    // reuse that file: Android can expose it through both /data/user/0 and /data/data.
    if (original <= limit) return voiceResult(uri, original)

    // Preserve the AAC data and drop the trailing frames that would run past
    // the limit. The EOS timestamp gives the last sample an explicit duration.
    val trimmed = File.createTempFile("voice-limit-", ".m4a", audio)
    try {
      val rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      val sampleUs = (1_024_000_000L + rate - 1) / rate
      extractor.selectTrack(0)
      val muxer = MediaMuxer(trimmed.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      try {
        val destination = muxer.addTrack(format)
        muxer.start()
        val buffer = ByteBuffer.allocate(16_384)
        val info = MediaCodec.BufferInfo()
        val first = extractor.sampleTime
        require(first >= 0)
        var end = 0L
        while (extractor.sampleTime >= 0) {
          val timestamp = extractor.sampleTime - first
          if (timestamp + sampleUs > limit) break
          buffer.clear()
          val count = extractor.readSampleData(buffer, 0)
          if (count <= 0) break
          info.set(0, count, timestamp, 0)
          muxer.writeSampleData(destination, buffer, info)
          end = timestamp + sampleUs
          if (!extractor.advance()) break
        }
        require(end > 0)
        info.set(0, 0, end, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
        muxer.writeSampleData(destination, buffer, info)
        muxer.stop()
      } finally { muxer.release() }
      val actual = durationUs(trimmed, 0)
      require(actual <= limit)
      return voiceResult(Uri.fromFile(trimmed).toString(), actual)
    } catch (failure: Exception) {
      trimmed.delete()
      throw failure
    }
  } finally { extractor.release() }
}

private fun durationUs(file: File, trackUs: Long): Long {
  val reader = MediaMetadataRetriever()
  try {
    reader.setDataSource(file.path)
    val movieMs = requireNotNull(reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull())
    require(movieMs > 0)
    return maxOf(movieMs * 1_000L, trackUs)
  } finally { reader.release() }
}

private fun voiceResult(uri: String, durationUs: Long) =
  mapOf("uri" to uri, "durationMs" to (durationUs + 999) / 1000)
