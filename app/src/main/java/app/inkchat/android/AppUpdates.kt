package app.inkchat.android

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.URI
import java.security.DigestOutputStream
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

private const val maxManifestBytes = 32 * 1024L
private const val maxApkBytes = 150 * 1024 * 1024L
private val sha256Pattern = Regex("[0-9a-fA-F]{64}")

private data class AppRelease(
    val versionCode: Long,
    val versionName: String,
    val apk: URI,
    val sha256: String,
    val notes: String
)

private class VerificationFailure : Exception()

@Composable
internal fun AppUpdates() {
    val address = BuildConfig.UPDATE_MANIFEST_URL
    if (address.isEmpty()) return

    val context = LocalContext.current
    val updater = remember(context) { AppUpdater(context.applicationContext, URI(address)) }
    var release by remember { mutableStateOf<AppRelease?>(null) }
    var dismissedVersion by rememberSaveable { mutableLongStateOf(0L) }
    var downloadRequested by rememberSaveable { mutableStateOf(false) }
    var downloading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    val installPermission = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        downloadRequested = context.packageManager.canRequestPackageInstalls()
        if (!downloadRequested) error = "需要允许从此 App 安装更新。"
    }

    LaunchedEffect(updater) {
        release = try {
            updater.check()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }
    }

    LaunchedEffect(downloadRequested, release) {
        val next = release ?: return@LaunchedEffect
        if (!downloadRequested) return@LaunchedEffect
        downloading = true
        error = ""
        try {
            val apk = updater.download(next)
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", apk)
            context.startActivity(Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            })
            dismissedVersion = next.versionCode
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: VerificationFailure) {
            error = "新版安装包校验失败，请确认发布文件后重试。"
        } catch (_: Exception) {
            error = "无法下载或打开安装包，请重试。"
        } finally {
            downloading = false
            downloadRequested = false
        }
    }

    val next = release?.takeIf { it.versionCode > dismissedVersion } ?: return
    AlertDialog(
        onDismissRequest = { if (!downloading) dismissedVersion = next.versionCode },
        title = { Text("发现 App 新版本 ${next.versionName}") },
        text = {
            Column {
                Text(next.notes.ifBlank { "下载安装包后，请在 Android 安装界面确认更新。" })
                if (downloading) LinearProgressIndicator()
                if (error.isNotEmpty()) Text(error)
            }
        },
        confirmButton = {
            TextButton(enabled = !downloading && !downloadRequested, onClick = {
                if (context.packageManager.canRequestPackageInstalls()) downloadRequested = true
                else {
                    val settings = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.fromParts("package", context.packageName, null))
                    runCatching { installPermission.launch(settings) }
                        .onFailure { error = "无法打开 Android 安装权限设置。" }
                }
            }) { Text(if (downloading) "正在下载" else "下载并更新") }
        },
        dismissButton = {
            TextButton(enabled = !downloading, onClick = { dismissedVersion = next.versionCode }) {
                Text("稍后")
            }
        }
    )
}

private class AppUpdater(private val context: Context, private val source: URI) {
    suspend fun check(): AppRelease? = withContext(Dispatchers.IO) {
        val body = readHttps(source) { connection ->
            val output = ByteArrayOutputStream()
            connection.inputStream.use { it.copyBoundedTo(output, maxManifestBytes) }
            output.toString(Charsets.UTF_8.name())
        }
        val json = JSONObject(body)
        val code = json.getLong("versionCode")
        if (code <= installed().version()) return@withContext null
        val checksum = json.getString("sha256")
        val apk = source.resolve(json.getString("apk"))
        require(sha256Pattern.matches(checksum) && isHttps(apk) && apk.host == source.host)
        AppRelease(code, json.getString("versionName").trim().take(64).ifEmpty { code.toString() },
            apk, checksum, json.optString("notes").trim().take(600))
    }

    suspend fun download(release: AppRelease): File = withContext(Dispatchers.IO) {
        val folder = File(context.cacheDir, "app-updates")
        check(folder.isDirectory || folder.mkdirs())
        val temporary = File.createTempFile("download-", ".apk", folder)
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            readHttps(release.apk) { connection ->
                require(connection.contentLengthLong <= maxApkBytes)
                connection.inputStream.use { input ->
                    DigestOutputStream(temporary.outputStream(), digest).use { output ->
                        input.copyBoundedTo(output, maxApkBytes)
                    }
                }
            }
            val hash = digest.digest().joinToString("") { "%02x".format(it) }
            if (!hash.equals(release.sha256, ignoreCase = true)) throw VerificationFailure()
            val packageInfo = context.packageManager.getPackageArchiveInfo(temporary.path, signingFlags())
                ?: throw VerificationFailure()
            val current = installed()
            if (packageInfo.packageName != context.packageName || packageInfo.version() != release.versionCode ||
                packageInfo.version() <= current.version() || packageInfo.signers().isEmpty() ||
                packageInfo.signers() != current.signers()) throw VerificationFailure()

            val apk = File(folder, "Majutsu-Index.apk")
            check(temporary.renameTo(apk))
            apk
        } finally {
            temporary.delete()
        }
    }

    @Suppress("DEPRECATION")
    private fun installed(): PackageInfo = context.packageManager.getPackageInfo(context.packageName, signingFlags())
}

@Suppress("DEPRECATION")
private fun signingFlags() = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES
    else PackageManager.GET_SIGNATURES

@Suppress("DEPRECATION")
private fun PackageInfo.version() = if (Build.VERSION.SDK_INT >= 28) longVersionCode else versionCode.toLong()

@Suppress("DEPRECATION")
private fun PackageInfo.signers() = (if (Build.VERSION.SDK_INT >= 28) signingInfo?.apkContentsSigners else signatures)
    ?.toSet().orEmpty()

private fun isHttps(uri: URI) = uri.scheme == "https" && uri.host != null && uri.userInfo == null &&
    uri.fragment == null && uri.port in listOf(-1, 443)

private fun <T> readHttps(source: URI, readBody: (HttpsURLConnection) -> T): T {
    var address = source
    repeat(5) {
        require(isHttps(address))
        val connection = address.toURL().openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.connectTimeout = 5_000
            connection.readTimeout = 12_000
            connection.setRequestProperty("Cache-Control", "no-cache")
            val status = connection.responseCode
            if (status == 200) return readBody(connection)
            check(status in listOf(301, 302, 303, 307, 308))
            address = address.resolve(requireNotNull(connection.getHeaderField("Location")))
        } finally {
            connection.disconnect()
        }
    }
    error("Too many redirects")
}

private fun InputStream.copyBoundedTo(output: OutputStream, limit: Long) {
    val buffer = ByteArray(32 * 1024)
    var remaining = limit
    while (true) {
        val count = read(buffer)
        if (count == -1) return
        require(count <= remaining)
        output.write(buffer, 0, count)
        remaining -= count
    }
}
