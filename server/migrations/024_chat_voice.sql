ALTER TABLE private_media DROP CONSTRAINT private_media_mime_check;
ALTER TABLE private_media ADD COLUMN duration_ms integer;
ALTER TABLE private_media ADD CONSTRAINT private_media_voice_type CHECK (
  mime IN ('image/jpeg', 'image/png', 'video/mp4') AND duration_ms IS NULL
  OR mime = 'audio/mp4' AND duration_ms IS NOT NULL AND duration_ms BETWEEN 350 AND 61000
    AND thumbnail IS NULL AND moment_id IS NULL AND comment_id IS NULL
);

ALTER TABLE p1_report_media DROP CONSTRAINT p1_report_media_mime_check;
ALTER TABLE p1_report_media ADD CONSTRAINT p1_report_media_mime_check
  CHECK (mime IN ('image/jpeg', 'image/png', 'video/mp4', 'audio/mp4'));
