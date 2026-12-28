import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.backgroundColor = .black
        let page = WebViewController()
        Unlock.shared.attach(scene, page: page)                    // the lock is down before the page exists
        window.rootViewController = page
        window.makeKeyAndVisible()
        self.window = window
    }

    func sceneWillResignActive(_ scene: UIScene) { Unlock.shared.inactive() }
    func sceneDidEnterBackground(_ scene: UIScene) { Unlock.shared.background() }
    func sceneWillEnterForeground(_ scene: UIScene) { Unlock.shared.foreground() }
    func sceneDidBecomeActive(_ scene: UIScene) { Unlock.shared.active() }
}
