import CoreLocation
import ExpoModulesCore
import UIKit

public final class PunchLocationModule: Module {
  private var request: PunchLocationRequest?

  public func definition() -> ModuleDefinition {
    Name("PunchLocation")

    AsyncFunction("capture") { (promise: Promise) in
      guard self.request == nil, UIApplication.shared.applicationState == .active else {
        promise.resolve(nil)
        return
      }
      self.request = PunchLocationRequest { [weak self] sample in
        self?.request = nil
        promise.resolve(sample)
      }
      self.request?.start()
    }.runOnQueue(.main)

    AsyncFunction("cancel") {
      self.request?.finish(nil)
    }.runOnQueue(.main)
  }
}

private final class PunchLocationRequest: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private var complete: (([String: Any]?) -> Void)?
  private var deadline: DispatchWorkItem?
  private var backgroundObserver: NSObjectProtocol?

  init(complete: @escaping ([String: Any]?) -> Void) {
    self.complete = complete
  }

  func start() {
    guard manager.authorizationStatus == .authorizedWhenInUse || manager.authorizationStatus == .authorizedAlways else {
      finish(nil)
      return
    }
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    let deadline = DispatchWorkItem { [weak self] in self?.finish(nil) }
    self.deadline = deadline
    DispatchQueue.main.asyncAfter(deadline: .now() + 8, execute: deadline)
    backgroundObserver = NotificationCenter.default.addObserver(
      forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
    ) { [weak self] _ in self?.finish(nil) }
    manager.startUpdatingLocation()
  }

  func finish(_ sample: [String: Any]?) {
    deadline?.cancel()
    if let backgroundObserver { NotificationCenter.default.removeObserver(backgroundObserver) }
    manager.stopUpdatingLocation()
    manager.delegate = nil
    let callback = complete
    complete = nil
    callback?(sample)
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let location = locations.last, location.horizontalAccuracy >= 0,
          CLLocationCoordinate2DIsValid(location.coordinate), abs(location.timestamp.timeIntervalSinceNow) <= 10 else { return }
    finish([
      "latitude": location.coordinate.latitude,
      "longitude": location.coordinate.longitude,
      "accuracy": location.horizontalAccuracy,
      "mocked": location.sourceInformation?.isSimulatedBySoftware ?? false,
    ])
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    if (error as? CLError)?.code == .locationUnknown { return }
    finish(nil)
  }
}
