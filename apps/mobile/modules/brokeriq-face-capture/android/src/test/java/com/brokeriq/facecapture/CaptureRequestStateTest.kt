package com.brokeriq.facecapture

import org.junit.Assert.*
import org.junit.Test

class CaptureRequestStateTest {
  @Test fun rejectsConcurrentLaunchAndAllowsRetryAfterFailure() {
    val state = CaptureRequestState()
    assertTrue(state.begin("first"))
    assertFalse(state.begin("duplicate"))
    state.finish("first")
    assertTrue(state.begin("retry"))
  }
  @Test fun cancellationBeforeActivityCreationSurvivesCoroutineCleanup() {
    val state = CaptureRequestState()
    state.begin("before-create")
    assertEquals("before-create", state.cancel())
    state.finish("before-create")
    assertTrue(state.isCanceled("before-create"))
    state.releaseCancellation("before-create")
    assertFalse(state.isCanceled("before-create"))
  }
  @Test fun aLateOldResultCannotReleaseTheNewRequest() {
    val state = CaptureRequestState()
    state.begin("old")
    state.cancel()
    state.finish("old")
    assertTrue(state.begin("new"))
    state.finish("old")
    assertFalse(state.begin("concurrent"))
    assertTrue(state.isCanceled("old"))
    assertFalse(state.isCanceled("new"))
    state.finish("new")
    assertTrue(state.begin("after-new"))
  }
  @Test fun cancelWhileIdleCannotCancelFutureCapture() {
    val state = CaptureRequestState()
    assertNull(state.cancel())
    assertTrue(state.begin("next"))
    assertFalse(state.isCanceled("next"))
  }
}
