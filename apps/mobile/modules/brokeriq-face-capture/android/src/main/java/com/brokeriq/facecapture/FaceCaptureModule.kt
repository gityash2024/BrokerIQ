package com.brokeriq.facecapture

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContract
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.UUID
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.Serializable
import java.net.URI

data class CaptureOptions(val owner: String, val labels: HashMap<String, String>, val dark: Boolean, val requestId: String = UUID.randomUUID().toString()) : Serializable
data class CaptureResult(val owner: String, val paths: List<String> = emptyList(), val error: String? = null, val requestId: String = "") {
  fun value(): Map<String, Any?> = mapOf("owner" to owner, "canceled" to paths.isEmpty(), "paths" to paths, "error" to error, "engine" to "mlkit-face-detection-16.1.7")
}
class CaptureContract : ActivityResultContract<CaptureOptions, CaptureResult>() {
  override fun createIntent(context: Context, input: CaptureOptions) = Intent(context, FaceCaptureActivity::class.java).putExtra("options", input)
  override fun parseResult(resultCode: Int, intent: Intent?): CaptureResult = CaptureResult(
    owner = intent?.getStringExtra("owner") ?: "",
    paths = if (resultCode == Activity.RESULT_OK) intent?.getStringArrayListExtra("paths") ?: emptyList() else emptyList(),
    error = intent?.getStringExtra("error"),
    requestId = intent?.getStringExtra("requestId") ?: "",
  )
}

class FaceCaptureModule : Module() {
  private val hostLauncher = CaptureHostLauncher(::receive)
  private var pending: CaptureResult? = null
  @Volatile private var active: Pair<CaptureOptions, CompletableDeferred<CaptureResult>>? = null

  private fun receive(result: CaptureResult) {
    val request = active
    if (request == null) {
      if (result.owner.isNotEmpty()) pending = result
    } else if (result.requestId == request.first.requestId || result.requestId.isEmpty()) {
      request.second.complete(if (result.owner.isEmpty()) result.copy(owner = request.first.owner) else result)
    }
  }

  private fun bindToCurrentHost(): ActivityResultLauncher<CaptureOptions> {
    val activity = appContext.currentActivity as? ComponentActivity
      ?: throw IllegalStateException("CAPTURE_HOST_UNAVAILABLE")
    return hostLauncher.bind(activity)
  }

  override fun definition() = ModuleDefinition {
    Name("BrokerIQFaceCapture")
    OnActivityDestroys {
      hostLauncher.release()
    }
    OnActivityEntersForeground {
      // Rebind the stable key before a recreated host delivers its pending result.
      runCatching { bindToCurrentHost() }
    }
    OnDestroy {
      active?.let { request ->
        captureRequests.cancel(request.first.requestId)
        FaceCaptureActivity.cancelActive(request.first.requestId)
        request.second.cancel()
      }
      Handler(Looper.getMainLooper()).post {
        active = null
        hostLauncher.release()
      }
    }
    AsyncFunction("capture") Coroutine { owner: String, labels: Map<String, String>, dark: Boolean ->
      withContext(Dispatchers.Main.immediate) {
        require(owner.matches(Regex("[A-Za-z0-9_-]{1,64}")))
        val options = CaptureOptions(owner, HashMap(labels), dark)
        if (!captureRequests.begin(options.requestId)) return@withContext CaptureResult(owner, error = "CAPTURE_ALREADY_OPEN").value()
        val result = CompletableDeferred<CaptureResult>()
        active = options to result
        pending = null
        try {
          try {
            val activity = appContext.currentActivity as? ComponentActivity
              ?: throw IllegalStateException("CAPTURE_HOST_UNAVAILABLE")
            hostLauncher.launch(activity, options)
          } catch (_: Exception) {
            // Android's launcher exceptions include the full input/options object.
            // Return only a stable code across the JavaScript boundary.
            return@withContext CaptureResult(owner, error = "CAPTURE_START_FAILED").value()
          }
          result.await().value()
        } finally {
          active = null
          captureRequests.finish(options.requestId)
        }
      }
    }
    AsyncFunction("pending") { owner: String ->
      runCatching { bindToCurrentHost() }
      val result = pending?.takeIf { it.owner == owner }
      if (result != null) pending = null
      result?.value()
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
    AsyncFunction("cancel") {
      captureRequests.cancel()
      FaceCaptureActivity.cancelActive()
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
    AsyncFunction("discard") { paths: List<String> ->
      val context = appContext.reactContext ?: return@AsyncFunction
      val root = File(context.cacheDir, "brokeriq-kyc-captures").canonicalFile
      for (path in paths.take(6)) {
        try {
          val uri = URI(path)
          val file = File(uri).canonicalFile
          if (uri.scheme == "file" && file.path.startsWith(root.path + File.separator) && file.name.matches(Regex("[a-f0-9-]+_(STRAIGHT|LEFT|RIGHT)\\.jpg"))) file.delete()
        } catch (_: Exception) { /* Only files created by this module may be discarded. */ }
      }
    }
  }
}
