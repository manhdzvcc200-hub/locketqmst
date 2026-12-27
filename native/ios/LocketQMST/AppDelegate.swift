import UIKit
import SwiftUI

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = UIHostingController(rootView: NativeRoot().overlay(UpdatePrompt(automatic:true)))
        window.overrideUserInterfaceStyle = AppAppearance.saved.style
        window.backgroundColor = .qmstPage
        window.makeKeyAndVisible()
        self.window = window
        DispatchQueue.global(qos:.utility).async { TemporaryMedia.prune() }
        return true
    }
}
