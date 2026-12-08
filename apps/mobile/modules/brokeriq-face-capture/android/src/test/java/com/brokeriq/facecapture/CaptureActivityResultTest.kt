package com.brokeriq.facecapture

import android.app.Activity
import android.view.WindowManager
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CaptureActivityResultTest {
  @Test fun deniedCameraReturnsSanitizedFailureAndCorrelatedOwner() {
    val options = CaptureOptions("scoped_owner", hashMapOf(), false)
    val contract = CaptureContract()
    val host = Robolectric.buildActivity(FaceCaptureActivity::class.java, contract.createIntent(RuntimeEnvironment.getApplication(), options)).create()
    val result = contract.parseResult(shadowOf(host.get()).resultCode, shadowOf(host.get()).resultIntent)
    assertEquals(Activity.RESULT_CANCELED, shadowOf(host.get()).resultCode)
    assertEquals(options.owner, result.owner)
    assertEquals(options.requestId, result.requestId)
    assertEquals("CAMERA_PERMISSION_REQUIRED", result.error)
    assertTrue(result.paths.isEmpty())
    assertTrue(host.get().window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE != 0)
    host.destroy()
  }

  @Test fun cancelBeforeOnCreateFinishesBeforeCameraStartupAndAllowsRetry() {
    val options = CaptureOptions("cancel_owner", hashMapOf(), false)
    assertTrue(captureRequests.begin(options.requestId))
    captureRequests.cancel()
    val contract = CaptureContract()
    val host = Robolectric.buildActivity(FaceCaptureActivity::class.java, contract.createIntent(RuntimeEnvironment.getApplication(), options)).create()
    val result = contract.parseResult(shadowOf(host.get()).resultCode, shadowOf(host.get()).resultIntent)
    assertTrue(host.get().isFinishing)
    assertEquals(options.owner, result.owner)
    assertEquals(options.requestId, result.requestId)
    assertNull(result.error)
    assertTrue(result.paths.isEmpty())
    host.destroy()
    captureRequests.finish(options.requestId)
    assertFalse(captureRequests.isCanceled(options.requestId))
    assertTrue(captureRequests.begin("retry-after-cancel"))
    captureRequests.finish("retry-after-cancel")
  }
}
