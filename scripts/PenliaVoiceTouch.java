import android.os.SystemClock;
import android.view.InputDevice;
import android.view.InputEvent;
import android.view.MotionEvent;
import java.lang.reflect.Method;

/** Inject a single uninterrupted touchscreen finger on the isolated emulator. */
public final class PenliaVoiceTouch {
    public static void main(String[] args) throws Exception {
        Class<?> manager = Class.forName("android.hardware.input.InputManagerGlobal");
        Object input = manager.getMethod("getInstance").invoke(null);
        Method inject = manager.getMethod("injectInputEvent", InputEvent.class, int.class);
        long down = SystemClock.uptimeMillis();
        float x = Float.parseFloat(args[0]);
        float y = Float.parseFloat(args[1]);
        send(input, inject, down, MotionEvent.ACTION_DOWN, x, y);
        for (int index = 2; index + 2 < args.length; index += 3) {
            float nextX = Float.parseFloat(args[index]);
            float nextY = Float.parseFloat(args[index + 1]);
            if (x != nextX || y != nextY) {
                for (int step = 1; step <= 12; step++) {
                    float progress = step / 12f;
                    send(input, inject, down, MotionEvent.ACTION_MOVE, x + (nextX - x) * progress, y + (nextY - y) * progress);
                    SystemClock.sleep(12);
                }
            }
            SystemClock.sleep(Integer.parseInt(args[index + 2]));
            x = nextX;
            y = nextY;
        }
        boolean canceled = args.length % 3 == 0 && args[args.length - 1].equals("cancel");
        send(input, inject, down, canceled ? MotionEvent.ACTION_CANCEL : MotionEvent.ACTION_UP, x, y);
    }

    private static void send(Object input, Method inject, long down, int action, float x, float y) throws Exception {
        MotionEvent event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0);
        event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try {
            if (!Boolean.TRUE.equals(inject.invoke(input, event, 2))) {
                throw new IllegalStateException("Android rejected touch action " + action);
            }
        } finally {
            event.recycle();
        }
    }
}
