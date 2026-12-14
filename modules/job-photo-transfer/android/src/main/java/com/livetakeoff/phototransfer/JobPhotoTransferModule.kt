package com.livetakeoff.phototransfer

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.*
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

private const val TAG = "livetakeoff-job-photos"
private const val CHANNEL = "job-photo-uploads"
private val transferLock = Any()

internal class TransferStore(private val context: Context) {
  private val root = File(context.noBackupFilesDir, "job-photo-transfers").apply { mkdirs() }
  private val preferences = context.getSharedPreferences(TAG, Context.MODE_PRIVATE)
  fun owner() = preferences.getString("owner", "") ?: ""
  fun owner(value: String) { check(preferences.edit().putString("owner", value).commit()) }
  fun file(id: String) = File(root, "$id.json")
  fun read(id: String): JSONObject? = synchronized(transferLock) { file(id).takeIf { it.exists() }?.let { JSONObject(it.readText()) } }
  fun write(id: String, record: JSONObject) = synchronized(transferLock) {
    val temporary = File(root, "$id.tmp")
    temporary.outputStream().use { output -> output.write(record.toString().toByteArray()); output.fd.sync() }
    check(temporary.renameTo(file(id))) { "Could not save photo transfer" }
  }
  fun records() = synchronized(transferLock) { root.listFiles()?.filter { it.extension == "json" }?.map { JSONObject(it.readText()) } ?: emptyList() }
  fun forget(id: String) = synchronized(transferLock) { file(id).delete(); Unit }
}

class JobPhotoTransferModule : Module() {
  private fun context() = requireNotNull(appContext.reactContext)
  override fun definition() = ModuleDefinition {
    Name("JobPhotoTransfer")
    AsyncFunction("setOwner") { owner: String ->
      val context = context(); val store = TransferStore(context)
      if (owner != store.owner()) {
        store.owner(owner)
        WorkManager.getInstance(context).cancelAllWorkByTag(TAG).result.get()
        store.records().forEach { record ->
          record.put("state", "failed").put("status", 401)
          store.write(record.getString("id"), record)
        }
      }
    }
    AsyncFunction("enqueue") { id: String, request: String ->
      require(id.matches(Regex("^[a-fA-F0-9-]+$")))
      val context = context(); val store = TransferStore(context); val payload = JSONObject(request)
      require(payload.getString("owner").isNotEmpty() && payload.getString("owner") == store.owner())
      val uri = Uri.parse(payload.getString("url"))
      require(uri.scheme == "https" || (uri.scheme == "http" && uri.host in listOf("localhost", "127.0.0.1", "10.0.2.2")))
      require(payload.getJSONArray("photos").length() in 1..5)
      val existing = store.read(id)
      if (existing == null || existing.optString("state") !in listOf("queued", "uploading", "done")) {
        store.write(id, JSONObject().put("id", id).put("owner", store.owner()).put("state", "queued").put("request", payload))
        val work = OneTimeWorkRequestBuilder<JobPhotoUploadWorker>()
          .setInputData(workDataOf("id" to id))
          .addTag(TAG).addTag(id)
          .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
          .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
          .build()
        // Native serialization continues through the complete selection without JS callbacks.
        WorkManager.getInstance(context).beginUniqueWork(TAG, ExistingWorkPolicy.APPEND_OR_REPLACE, work).enqueue().result.get()
      }
    }
    AsyncFunction("list") {
      val context = context(); val store = TransferStore(context)
      val active = WorkManager.getInstance(context).getWorkInfosByTag(TAG).get()
        .filter { !it.state.isFinished }.flatMap { it.tags }.toSet()
      val result = JSONArray()
      store.records().filter { it.optString("owner") == store.owner() }.forEach { record ->
        val id = record.getString("id")
        if (record.optString("state") in listOf("queued", "uploading") && id !in active) {
          record.put("state", "failed").put("status", 0); store.write(id, record)
        }
        val view = JSONObject(record.toString()); view.remove("request"); result.put(view)
      }
      result.toString()
    }
    AsyncFunction("cancel") { id: String ->
      val context = context(); val store = TransferStore(context)
      WorkManager.getInstance(context).cancelAllWorkByTag(id).result.get()
      store.read(id)?.let { it.put("state", "failed").put("status", 0); store.write(id, it) }
    }
    AsyncFunction("forget") { id: String -> TransferStore(context()).forget(id) }
  }
}

class JobPhotoUploadWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
  @Volatile private var call: Call? = null
  override fun onStopped() { call?.cancel(); super.onStopped() }
  private fun foreground(): ForegroundInfo {
    val manager = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel(CHANNEL, "Photo uploads", NotificationManager.IMPORTANCE_LOW))
    val notification = NotificationCompat.Builder(applicationContext, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_upload).setContentTitle("LiveTakeoff photo upload")
      .setContentText("Saving job photos. You can keep using your phone.")
      .setOngoing(true).setSilent(true).build()
    return if (Build.VERSION.SDK_INT >= 29) ForegroundInfo(47120, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      else ForegroundInfo(47120, notification)
  }
  override fun doWork(): Result {
    val id = inputData.getString("id") ?: return Result.success()
    val store = TransferStore(applicationContext)
    val record = store.read(id) ?: return Result.success()
    if (record.optString("owner") != store.owner() || store.owner().isEmpty() || isStopped) return Result.success()
    try {
      setForegroundAsync(foreground()).get()
      record.put("state", "uploading"); store.write(id, record)
      val payload = record.getJSONObject("request")
      val body = MultipartBody.Builder().setType(MultipartBody.FORM)
      val fields = payload.getJSONObject("fields")
      fields.keys().forEach { key -> body.addFormDataPart(key, fields.getString(key)) }
      val photos = payload.getJSONArray("photos")
      for (i in 0 until photos.length()) {
        val photo = photos.getJSONObject(i)
        val file = File(requireNotNull(Uri.parse(photo.getString("uri")).path))
        check(file.isFile) { "Saved photo is unavailable" }
        body.addFormDataPart("photo_id", photo.getString("id"))
        body.addFormDataPart("taken_at", photo.optString("takenAt"))
        body.addFormDataPart("photo", photo.getString("name"), file.asRequestBody(photo.getString("type").toMediaType()))
      }
      if (isStopped || record.optString("owner") != store.owner()) return Result.success()
      val request = Request.Builder().url(payload.getString("url"))
        .header("Authorization", payload.getString("authorization")).post(body.build()).build()
      val client = OkHttpClient.Builder().connectTimeout(30, TimeUnit.SECONDS).readTimeout(90, TimeUnit.SECONDS)
        .writeTimeout(90, TimeUnit.SECONDS).callTimeout(5, TimeUnit.MINUTES).followRedirects(false).build()
      call = client.newCall(request)
      call!!.execute().use { response ->
        val responseBody = response.body?.byteStream()?.use { input ->
          val output = java.io.ByteArrayOutputStream()
          val buffer = ByteArray(8192)
          while (output.size() < 1048576) {
            val count = input.read(buffer, 0, minOf(buffer.size, 1048576 - output.size()))
            if (count < 0) break
            output.write(buffer, 0, count)
          }
          output.toString("UTF-8")
        } ?: ""
        if (isStopped || record.optString("owner") != store.owner()) return Result.success()
        val retry = response.code in listOf(408, 429, 499) || response.code >= 500
        if (retry && runAttemptCount < 3) {
          record.put("state", "queued"); store.write(id, record); return Result.retry()
        }
        record.put("state", if (response.isSuccessful) "done" else "failed")
          .put("status", response.code).put("body", responseBody)
        record.remove("request") // Discard credentials once the transfer has finished.
        store.write(id, record)
      }
    } catch (error: Exception) {
      if (isStopped || record.optString("owner") != store.owner()) return Result.success()
      if (runAttemptCount < 3 && error is IOException) {
        record.put("state", "queued"); store.write(id, record); return Result.retry()
      }
      record.put("state", "failed").put("status", 0)
      record.remove("request"); store.write(id, record)
    } finally { call = null }
    // A rejected batch must not cancel every later batch in WorkManager's chain.
    return Result.success()
  }
}
