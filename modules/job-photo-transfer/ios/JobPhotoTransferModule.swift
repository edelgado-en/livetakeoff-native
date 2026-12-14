import ExpoModulesCore
import Foundation
import UIKit

public class JobPhotoTransferModule: Module {
  public func definition() -> ModuleDefinition {
    Name("JobPhotoTransfer")
    AsyncFunction("setOwner") { (owner: String, promise: Promise) in PhotoTransfers.shared.setOwner(owner, promise) }
    AsyncFunction("enqueue") { (id: String, request: String) in try PhotoTransfers.shared.enqueue(id, request) }
    AsyncFunction("list") { (promise: Promise) in PhotoTransfers.shared.list(promise) }
    AsyncFunction("cancel") { (id: String, promise: Promise) in PhotoTransfers.shared.cancel(id, promise) }
    AsyncFunction("forget") { (id: String) in PhotoTransfers.shared.forget(id) }
  }
}

public class JobPhotoTransferDelegate: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
    guard identifier == PhotoTransfers.identifier else { completionHandler(); return }
    PhotoTransfers.shared.completion = completionHandler
    _ = PhotoTransfers.shared.session
  }
}

// Mutable transfer state is guarded by lock; completion is accessed on the main queue.
private final class PhotoTransfers: NSObject, URLSessionDataDelegate, URLSessionTaskDelegate, @unchecked Sendable {
  static let shared = PhotoTransfers()
  static let identifier = "com.livetakeoff.job-photos.v1"
  private let lock = NSRecursiveLock()
  private let defaults = UserDefaults.standard
  private var buffers: [Int: Data] = [:]
  private var refreshing = false
  private var afterRefresh: [() -> Void] = []
  var completion: (() -> Void)?
  private let root: URL = {
    var directory = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("JobPhotoTransfers", isDirectory: true)
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    var values = URLResourceValues(); values.isExcludedFromBackup = true
    try? directory.setResourceValues(values)
    return directory
  }()
  private var storedSession: URLSession?
  var session: URLSession {
    lock.lock(); defer { lock.unlock() }
    if let existing = storedSession { return existing }
    let configuration = URLSessionConfiguration.background(withIdentifier: Self.identifier)
    configuration.isDiscretionary = false
    configuration.sessionSendsLaunchEvents = true
    configuration.waitsForConnectivity = true
    configuration.allowsCellularAccess = true
    configuration.httpMaximumConnectionsPerHost = 1
    configuration.timeoutIntervalForResource = 86400
    let queue = OperationQueue(); queue.maxConcurrentOperationCount = 1
    let created = URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
    storedSession = created
    return created
  }

  private func path(_ id: String, _ suffix: String) -> URL { root.appendingPathComponent("\(id).\(suffix)") }
  private func valid(_ id: String) throws {
    guard id.range(of: "^[a-fA-F0-9-]+$", options: .regularExpression) != nil else { throw failure("Invalid upload identifier") }
  }
  private func failure(_ message: String) -> NSError { NSError(domain: "JobPhotoTransfer", code: 1, userInfo: [NSLocalizedDescriptionKey: message]) }
  private func read(_ id: String) -> [String: Any]? {
    guard let data = try? Data(contentsOf: path(id, "json")) else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }
  private func write(_ id: String, _ record: [String: Any]) throws {
    let data = try JSONSerialization.data(withJSONObject: record)
    try data.write(to: path(id, "json"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
  private func records() -> [[String: Any]] {
    let owner = defaults.string(forKey: "jobPhotoTransferOwner") ?? ""
    return ((try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? [])
      .filter { $0.pathExtension == "json" }
      .compactMap { read($0.deletingPathExtension().lastPathComponent) }
      .filter { ($0["owner"] as? String) == owner }
  }
  private func resumeNext(after callback: (() -> Void)? = nil) {
    // HTTP/2 multiplexes requests even with httpMaximumConnectionsPerHost = 1.
    // Keep later requests on disk and create only one running task at a time.
    lock.lock(); defer { lock.unlock() }
    if let callback { afterRefresh.append(callback) }
    if refreshing { return }
    refreshing = true
    session.getAllTasks { tasks in
      self.lock.lock(); defer { self.lock.unlock() }
      defer {
        self.refreshing = false
        let callbacks = self.afterRefresh; self.afterRefresh = []
        callbacks.forEach { $0() }
      }
      var hasActive = false
      for var record in self.records() where ["queued", "uploading"].contains(record["state"] as? String ?? "") {
        guard let id = record["id"] as? String else { continue }
        if let task = tasks.first(where: { $0.taskDescription == id && $0.taskIdentifier == record["taskIdentifier"] as? Int && $0.state != .completed && $0.state != .canceling }) {
          hasActive = true
          if task.state == .suspended { task.resume() }
        } else if record["state"] as? String == "uploading" || record["taskIdentifier"] != nil {
          // Recover an OS-discarded task using the exact saved body. Older builds
          // did not persist request headers, so JS must recover those records.
          record["state"] = record["request"] == nil ? "failed" : "queued"
          record["status"] = 0; record.removeValue(forKey: "taskIdentifier")
          try? self.write(id, record)
        }
      }
      if hasActive { return }
      guard var next = self.records().filter({ $0["state"] as? String == "queued" })
        .min(by: { ($0["createdAt"] as? Double ?? 0) < ($1["createdAt"] as? Double ?? 0) }),
        let id = next["id"] as? String, let saved = next["request"] as? [String: String],
        let urlText = saved["url"], let url = URL(string: urlText) else { return }
      var request = URLRequest(url: url); request.httpMethod = "POST"
      request.setValue(saved["authorization"], forHTTPHeaderField: "Authorization")
      request.setValue(saved["contentType"], forHTTPHeaderField: "Content-Type")
      let task = self.session.uploadTask(with: request, fromFile: self.path(id, "body"))
      task.taskDescription = id
      if let retryAt = next["retryAt"] as? Double { task.earliestBeginDate = Date(timeIntervalSince1970: retryAt) }
      next["state"] = "uploading"; next["taskIdentifier"] = task.taskIdentifier
      do { try self.write(id, next); task.resume() }
      catch { task.cancel() }
    }
  }
  func setOwner(_ owner: String, _ promise: Promise) {
    lock.lock(); defer { lock.unlock() }
    let old = defaults.string(forKey: "jobPhotoTransferOwner") ?? ""
    defaults.set(owner, forKey: "jobPhotoTransferOwner")
    if old == owner { promise.resolve(); return }
    // Persist the account change before cancelling; callbacks cannot restart old work.
    for url in (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? [] where url.pathExtension == "json" {
      let id = url.deletingPathExtension().lastPathComponent
      if var record = read(id) {
        record["state"] = "failed"; record["status"] = 401
        record.removeValue(forKey: "request"); try? write(id, record)
      }
    }
    session.getAllTasks { tasks in tasks.forEach { $0.cancel() }; promise.resolve() }
  }

  func enqueue(_ id: String, _ requestJSON: String) throws {
    lock.lock(); defer { lock.unlock() }
    try valid(id)
    guard let data = requestJSON.data(using: .utf8),
      let payload = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      let owner = payload["owner"] as? String, !owner.isEmpty,
      owner == defaults.string(forKey: "jobPhotoTransferOwner"),
      let urlText = payload["url"] as? String, let url = URL(string: urlText),
      let authorization = payload["authorization"] as? String,
      let photos = payload["photos"] as? [[String: String]], !photos.isEmpty, photos.count <= 5,
      let fields = payload["fields"] as? [String: String]
    else { throw failure("Invalid photo transfer or signed-out account") }
    guard url.scheme == "https" || (url.scheme == "http" && ["localhost", "127.0.0.1", "10.0.2.2"].contains(url.host ?? "")) else { throw failure("Invalid upload URL") }
    if let existing = read(id), ["queued", "uploading", "done"].contains(existing["state"] as? String ?? "") { return }
    let boundary = "LTO-\(UUID().uuidString)"
    let body = path(id, "body")
    FileManager.default.createFile(atPath: body.path, contents: nil, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    let output = try FileHandle(forWritingTo: body)
    defer { try? output.close() }
    func text(_ value: String) throws { try output.write(contentsOf: Data(value.utf8)) }
    func field(_ name: String, _ value: String) throws {
      try text("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n")
    }
    for (name, value) in fields { try field(name, value) }
    for photo in photos {
      guard let uri = photo["uri"], let source = URL(string: uri), source.isFileURL,
        let name = photo["name"], let type = photo["type"], let photoID = photo["id"] else { throw failure("Missing photo file") }
      try field("photo_id", photoID); try field("taken_at", photo["takenAt"] ?? "")
      let safeName = name.replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
      try text("--\(boundary)\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"\(safeName)\"\r\nContent-Type: \(type)\r\n\r\n")
      let input = try FileHandle(forReadingFrom: source)
      defer { try? input.close() }
      while let chunk = try input.read(upToCount: 65536), !chunk.isEmpty { try output.write(contentsOf: chunk) }
      try text("\r\n")
    }
    try text("--\(boundary)--\r\n"); try output.synchronize()
    try write(id, ["id": id, "owner": owner, "state": "queued", "createdAt": Date().timeIntervalSince1970,
      "request": ["url": url.absoluteString, "authorization": authorization, "contentType": "multipart/form-data; boundary=\(boundary)"]])
    resumeNext()
  }

  func list(_ promise: Promise) {
    resumeNext(after: {
      self.lock.lock(); defer { self.lock.unlock() }
      let records = self.records().map { record -> [String: Any] in
        var result = record; result.removeValue(forKey: "request"); return result
      }
      do { promise.resolve(String(data: try JSONSerialization.data(withJSONObject: records), encoding: .utf8) ?? "[]") }
      catch { promise.reject(error) }
    })
  }
  func cancel(_ id: String, _ promise: Promise) {
    lock.lock(); defer { lock.unlock() }
    if var record = read(id) {
      record["state"] = "failed"; record["status"] = 0; record["cancelled"] = true
      record.removeValue(forKey: "request"); try? write(id, record)
    }
    session.getAllTasks { tasks in tasks.filter { $0.taskDescription == id }.forEach { $0.cancel() }; promise.resolve() }
  }
  func forget(_ id: String) {
    lock.lock(); defer { lock.unlock() }
    try? FileManager.default.removeItem(at: path(id, "json"))
    try? FileManager.default.removeItem(at: path(id, "body"))
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    lock.lock(); defer { lock.unlock() }
    // API responses are small; don't retain a proxy error page without bounds.
    if (buffers[dataTask.taskIdentifier]?.count ?? 0) < 1048576 { buffers[dataTask.taskIdentifier, default: Data()].append(data) }
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64, totalBytesSent: Int64, totalBytesExpectedToSend: Int64) {
    lock.lock(); defer { lock.unlock() }
    guard let id = task.taskDescription, var record = read(id), (record["state"] as? String) != "failed", record["taskIdentifier"] as? Int == task.taskIdentifier else { return }
    let progress = totalBytesExpectedToSend > 0 ? Double(totalBytesSent) / Double(totalBytesExpectedToSend) : 0
    if record["state"] as? String == "uploading", progress - (record["progress"] as? Double ?? 0) < 0.02 { return }
    record["state"] = "uploading"
    record["progress"] = progress
    try? write(id, record)
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    lock.lock(); defer { lock.unlock() }
    defer { resumeNext() }
    let body = buffers.removeValue(forKey: task.taskIdentifier) ?? Data()
    guard let id = task.taskDescription, var record = read(id), record["owner"] as? String == defaults.string(forKey: "jobPhotoTransferOwner"), record["taskIdentifier"] as? Int == task.taskIdentifier else { return }
    // A cancellation callback from a previous attempt must not overwrite its retry.
    if (error as NSError?)?.code == NSURLErrorCancelled || record["cancelled"] as? Bool == true { return }
    let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
    let retries = record["retries"] as? Int ?? 0
    let retryable = error != nil || status == 0 || [408, 429, 499].contains(status) || status >= 500
    if retryable, retries < 3, record["request"] != nil {
      // The same multipart file preserves the API's per-photo idempotency keys.
      // URLSession owns the delayed retry, including while JavaScript is suspended.
      record["retryAt"] = Date().addingTimeInterval(30 * pow(2, Double(retries))).timeIntervalSince1970
      record["state"] = "queued"; record.removeValue(forKey: "taskIdentifier")
      record["retries"] = retries + 1; record["progress"] = 0
      do { try write(id, record); return }
      catch { /* Leave the saved photos available for JS recovery. */ }
    }
    record["state"] = error == nil && (200..<300).contains(status) ? "done" : "failed"
    record["status"] = error == nil ? status : 0
    record["body"] = String(data: body, encoding: .utf8) ?? ""
    record.removeValue(forKey: "request")
    try? write(id, record)
  }
  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    resumeNext(after: {
      DispatchQueue.main.async { let handler = self.completion; self.completion = nil; handler?() }
    })
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}
