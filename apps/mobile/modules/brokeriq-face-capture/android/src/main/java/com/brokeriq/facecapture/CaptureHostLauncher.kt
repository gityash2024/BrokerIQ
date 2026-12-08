package com.brokeriq.facecapture

import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.lifecycle.Lifecycle
import java.lang.ref.WeakReference

/** Owns only the registration belonging to the current React host Activity. */
internal class CaptureHostLauncher(private val receive: (CaptureResult) -> Unit) {
  private var launcher: ActivityResultLauncher<CaptureOptions>? = null
  private var host = WeakReference<ComponentActivity>(null)

  fun bind(activity: ComponentActivity): ActivityResultLauncher<CaptureOptions> {
    check(!activity.isFinishing && !activity.isDestroyed && activity.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED))
    if (host.get() !== activity || launcher == null) {
      release()
      host = WeakReference(activity)
      // Expo's helper can still reference a destroyed host during recreation.
      // This overload binds to the actual current registry and permits onStart registration.
      launcher = activity.activityResultRegistry.register("brokeriq.face.capture", CaptureContract(), receive)
    }
    return checkNotNull(launcher)
  }

  fun launch(activity: ComponentActivity, options: CaptureOptions) {
    check(activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))
    bind(activity).launch(options)
  }

  fun release() {
    launcher?.unregister()
    launcher = null
    host.clear()
  }
}
