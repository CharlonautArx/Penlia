package app.penlia.chatinsets

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Observes presses on ReactEditText without taking ordinary taps, cursor edits or scrolling
 * away from the native editor. A recognized hold owns the rest of that same touch stream.
 */
class PenliaVoiceGestureModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private val bindings = mutableMapOf<String, Hold>()

  override fun definition() = ModuleDefinition {
    Name("PenliaVoiceGesture")
    Events("onHold")
    AsyncFunction("finalizeFile") { uri: String, maximumMs: Int ->
      finalVoiceFile(requireNotNull(appContext.reactContext), uri, maximumMs)
    }
    AsyncFunction("bind") { id: String, editorTag: Int, controlsTag: Int, delay: Int, diameter: Double, gap: Double ->
      val root = appContext.currentActivity?.window?.decorView ?: return@AsyncFunction false
      val editor = root.findViewById<View>(editorTag) as? EditText ?: return@AsyncFunction false
      val controls = root.findViewById<View>(controlsTag) ?: return@AsyncFunction false
      bindings.remove(id)?.dispose()
      bindings[id] = Hold(id, editor, controls, delay.toLong(), diameter.toFloat() / 2, gap)
      true
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("unbind") { id: String -> bindings.remove(id)?.dispose(); Unit }.runOnQueue(Queues.MAIN)
    OnDestroy { main.post { bindings.values.forEach { it.dispose() }; bindings.clear() } }
  }

  private inner class Hold(
    private val id: String,
    private val editor: EditText,
    private val controls: View,
    private val delay: Long,
    private val radius: Float,
    private val gap: Double,
  ) : View.OnTouchListener, View.OnAttachStateChangeListener {
    private val position = IntArray(2)
    private val density = editor.resources.displayMetrics.density
    private val slop = ViewConfiguration.get(editor.context).scaledTouchSlop.toFloat()
    private var downX = 0f
    private var downY = 0f
    private var downTime = 0L
    private var ownsTouch = false
    private var active = false
    private var hovering = false
    private var editorHadFocus = false
    private var wasSoftInputEnabled = true
    private val recognize = Runnable {
      if (!editor.isAttachedToWindow || !editor.hasWindowFocus()) return@Runnable
      if (!editorHadFocus) editor.showSoftInputOnFocus = false
      val cancellation = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), MotionEvent.ACTION_CANCEL, downX, downY, 0)
      try { editor.onTouchEvent(cancellation) }
      finally { cancellation.recycle() }
      ownsTouch = true
      active = true
      emit("start")
    }

    init {
      editor.setOnTouchListener(this)
      editor.addOnAttachStateChangeListener(this)
    }

    override fun onTouch(view: View, event: MotionEvent): Boolean {
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          finish(false)
          ownsTouch = false
          editorHadFocus = editor.hasFocus()
          wasSoftInputEnabled = editor.showSoftInputOnFocus
          downX = event.x
          downY = event.y
          downTime = event.downTime
          main.postDelayed(recognize, delay)
        }
        MotionEvent.ACTION_MOVE -> {
          if (active) {
            val cancel = zone(event) == "cancel"
            if (hovering != cancel) {
              hovering = cancel
              emit(if (cancel) "hover" else "leave")
            }
          } else {
            val x = event.x - downX
            val y = event.y - downY
            if (x * x + y * y > slop * slop) main.removeCallbacks(recognize)
          }
        }
        MotionEvent.ACTION_UP -> finish(active && zone(event) == "send")
        MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_CANCEL -> finish(false)
      }
      return ownsTouch
    }

    private fun zone(event: MotionEvent): String {
      controls.getLocationOnScreen(position)
      val x = (event.rawX - position[0]) / density
      val y = (event.rawY - position[1]) / density
      val width = controls.width / density
      val dx = x - width / 2
      val dy = y + gap.toFloat() + radius
      if (dx * dx + dy * dy <= radius * radius) return "cancel"
      if (x >= 0 && x <= width && y >= 0 && y <= controls.height / density) return "send"
      return "outside"
    }

    private fun finish(send: Boolean) {
      main.removeCallbacks(recognize)
      if (active) {
        if (!editorHadFocus) {
          if (editor.hasFocus()) {
            editor.clearFocus()
            editor.context.getSystemService(InputMethodManager::class.java)
              ?.hideSoftInputFromWindow(editor.windowToken, 0)
          }
          editor.showSoftInputOnFocus = wasSoftInputEnabled
        }
        emit(if (send) "send" else "cancel")
      }
      active = false
      hovering = false
    }

    private fun emit(phase: String) = sendEvent("onHold", mapOf("id" to id, "phase" to phase))

    override fun onViewAttachedToWindow(view: View) = Unit
    override fun onViewDetachedFromWindow(view: View) { dispose(); bindings.remove(id) }

    fun dispose() {
      finish(false)
      editor.removeOnAttachStateChangeListener(this)
      editor.setOnTouchListener(null)
    }
  }
}
