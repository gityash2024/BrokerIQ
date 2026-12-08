package com.brokeriq.facecapture

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CaptureHostLauncherTest {
  private fun options() = CaptureOptions("owner_hash", hashMapOf("title" to "Face captures"), false)

  @Test fun launchesAfterCurrentHostHasAlreadyResumed() {
    val host = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val binding = CaptureHostLauncher { }
    binding.launch(host.get(), options())
    assertEquals(FaceCaptureActivity::class.java.name, shadowOf(host.get()).nextStartedActivityForResult.intent.component?.className)
    binding.release()
    host.pause().stop().destroy()
  }

  @Test fun recreatedHostNeverReusesTheDestroyedRegistry() {
    val first = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val binding = CaptureHostLauncher { }
    val stale = binding.bind(first.get())
    first.pause().stop().destroy()
    // The cached old launcher models precisely the client-reported stale-registration path.
    binding.release()
    assertThrows(IllegalStateException::class.java) { stale.launch(options()) }
    val current = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val rebound = binding.bind(current.get())
    assertNotSame(stale, rebound)
    binding.launch(current.get(), options())
    assertNotNull(shadowOf(current.get()).nextStartedActivityForResult)
    binding.release()
    current.pause().stop().destroy()
  }

  @Test fun missingForegroundHostFailsBeforeItCanLaunchAnActivity() {
    val host = Robolectric.buildActivity(ComponentActivity::class.java).create()
    val binding = CaptureHostLauncher { }
    assertThrows(IllegalStateException::class.java) { binding.bind(host.get()) }
    host.destroy()
  }

  @Test fun pausedHostMayRegisterRestoredResultsButCannotStartANewCapture() {
    val host = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val binding = CaptureHostLauncher { }
    host.pause()
    binding.bind(host.get())
    assertThrows(IllegalStateException::class.java) { binding.launch(host.get(), options()) }
    assertNull(shadowOf(host.get()).nextStartedActivityForResult)
    binding.release()
    host.stop().destroy()
  }
  @Test fun pendingActivityResultIsDeliveredToTheRecreatedHostWithItsOriginalOwner() {
    val delivered = mutableListOf<CaptureResult>()
    val binding = CaptureHostLauncher { delivered.add(it) }
    val first = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val input = options()
    binding.launch(first.get(), input)
    val launched = shadowOf(first.get()).nextStartedActivityForResult
    val saved = Bundle()
    first.pause().saveInstanceState(saved).stop().destroy()
    binding.release()
    val current = Robolectric.buildActivity(ComponentActivity::class.java).create(saved).start().resume().visible()
    current.get().activityResultRegistry.dispatchResult(launched.requestCode, Activity.RESULT_OK,
      Intent().putExtra("owner", input.owner).putExtra("requestId", input.requestId)
        .putStringArrayListExtra("paths", arrayListOf("straight.jpg", "left.jpg", "right.jpg")))
    binding.bind(current.get())
    assertEquals(1, delivered.size)
    assertEquals(input.owner, delivered.single().owner)
    assertEquals(input.requestId, delivered.single().requestId)
    assertEquals(listOf("straight.jpg", "left.jpg", "right.jpg"), delivered.single().paths)
    binding.release()
    current.pause().stop().destroy()
  }

}
