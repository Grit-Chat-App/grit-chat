import React
import ReactAppDependencyProvider
import React_RCTAppDelegate
import UIKit

// The app uses the UIScene life cycle. An app built with the iOS 27 SDK that does not is refused at
// launch on iOS 27 ("UIScene life cycle is required for apps built with this SDK"): the process is
// killed two seconds in, before React Native draws anything. So the app delegate only builds the
// React Native factory, and the scene delegate below owns the window and starts React Native in it.
// The scene is declared in Info.plist under UIApplicationSceneManifest; the app has one window and
// does not support multiple scenes.
@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  // Kept in step with the scene's window. React Native modules and pods still ask the app delegate
  // for `window`, and an app delegate without one sends them to nil.
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  // Handed to React Native when the scene connects, which is after this method returns.
  var launchOptions: [UIApplication.LaunchOptionsKey: Any]?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory
    self.launchOptions = launchOptions

    return true
  }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else {
      return
    }
    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate,
      let factory = appDelegate.reactNativeFactory
    else {
      // The factory is built in didFinishLaunching, which always runs before a scene connects. A
      // missing factory means the launch itself is broken, and a blank window would hide that.
      fatalError("Grit Chat: the React Native factory was not built before the scene connected")
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window

    factory.startReactNative(
      withModuleName: "GritChat",
      in: window,
      launchOptions: appDelegate.launchOptions
    )
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
    #if DEBUG
      RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
    #else
      Bundle.main.url(forResource: "main", withExtension: "jsbundle")
    #endif
  }
}
