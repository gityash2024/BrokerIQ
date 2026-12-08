package com.brokeriq.facecapture

/** Shared with the launched Activity so cancellation before onCreate is not lost. */
internal class CaptureRequestState {
  private var activeId: String? = null
  private val canceledIds = mutableSetOf<String>()

  @Synchronized fun begin(id: String): Boolean {
    if (activeId != null) return false
    activeId = id
    return true
  }
  @Synchronized fun cancel(id: String? = activeId): String? = id?.also { canceledIds.add(it) }
  @Synchronized fun isCanceled(id: String) = canceledIds.contains(id)
  @Synchronized fun releaseCancellation(id: String) { canceledIds.remove(id) }
  @Synchronized fun finish(id: String) {
    if (activeId == id) activeId = null
  }
}
internal val captureRequests = CaptureRequestState()
