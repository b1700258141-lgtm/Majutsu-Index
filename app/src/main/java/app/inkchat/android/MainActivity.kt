package app.inkchat.android

import android.app.Activity
import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.webkit.ValueCallback
import android.webkit.PermissionRequest
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val edgeColor = getColor(R.color.edge_background)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(edgeColor),
            navigationBarStyle = SystemBarStyle.dark(edgeColor)
        )
        setContent { InkChat() }
    }
}

@Composable
private fun InkChat() {
    val context = androidx.compose.ui.platform.LocalContext.current
    val web = remember { WebController() }
    var chooser by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    var audioRequest by remember { mutableStateOf<PermissionRequest?>(null) }
    val microphone = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        audioRequest?.let {
            if (allowed) it.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else it.deny()
        }
        audioRequest = null
    }
    val files = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val clips = result.data?.clipData
        val picked = if (result.resultCode != Activity.RESULT_OK) null
            else clips?.let { Array(it.itemCount) { index -> it.getItemAt(index).uri } }
                ?: result.data?.data?.let { arrayOf(it) }
        chooser?.onReceiveValue(picked)
        chooser = null
    }
    MaterialTheme(colorScheme = darkColorScheme(primary = Color(0xff8ecdeb), surface = Color(0xff172331))) {
        Surface(Modifier.fillMaxSize(), color = Color(context.getColor(R.color.edge_background))) {
            Box(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
                WebPane(web, onAudio = { request ->
                    if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    } else if (audioRequest == null) {
                        audioRequest = request
                        microphone.launch(Manifest.permission.RECORD_AUDIO)
                    } else request.deny()
                }, onAudioCancelled = { request ->
                    if (audioRequest === request) audioRequest = null
                }) { callback, intent ->
                    chooser?.onReceiveValue(null)
                    chooser = callback
                    runCatching { files.launch(intent) }.onFailure {
                        chooser?.onReceiveValue(null)
                        chooser = null
                        web.error = "无法打开文件选择器。"
                    }
                }
                AppUpdates()
            }
        }
    }
}
