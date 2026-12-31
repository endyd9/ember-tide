import UIKit
import WebKit

private final class Port: NSObject, WKURLSchemeHandler, WKScriptMessageHandler, WKNavigationDelegate {
    private let formats = ["html":"text/html", "mjs":"application/javascript", "css":"text/css", "png":"image/png", "wav":"audio/wav"]
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "localhost",
              url.path.range(of: #"^/((client|shared)/[a-zA-Z0-9_-]+\.(html|css|mjs|png)|client/(battle|boss|effects)\.wav)$"#, options:.regularExpression) != nil,
              let type = formats[url.pathExtension], let root = Bundle.main.resourceURL,
              let data = try? Data(contentsOf:root.appendingPathComponent(String(url.path.dropFirst()))) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        task.didReceive(URLResponse(url:url, mimeType:type, expectedContentLength:data.count,
            textEncodingName:(type == "image/png" || type == "audio/wav") ? nil : "utf-8"))
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.absoluteString == "capacitor://localhost/client/index.html" ? .allow : .cancel)
    }
    func userContentController(_ controller: WKUserContentController, didReceive msg: WKScriptMessage) {
        guard msg.frameInfo.isMainFrame, let strength = msg.body as? Double, strength > 0 else { return }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred(intensity:min(1, strength / 80))
    }
}

@main
final class Keeper: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    private let port = Port()
    private var view: WKWebView?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey:Any]?) -> Bool {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(port, forURLScheme:"capacitor")
        config.userContentController.add(port, name:"pulse")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let web = WKWebView(frame:.zero, configuration:config)
        web.navigationDelegate = port
        web.isOpaque = false
        web.backgroundColor = UIColor(red:0.03,green:0.08,blue:0.16,alpha:1)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.allowsLinkPreview = false
        let controller = UIViewController()
        controller.view = web
        let win = UIWindow(frame: UIScreen.main.bounds)
        win.rootViewController = controller
        win.makeKeyAndVisible()
        window = win
        view = web
        web.load(URLRequest(url:URL(string:"capacitor://localhost/client/index.html")!))
        return true
    }
    func applicationWillResignActive(_ application:UIApplication) {
        view?.evaluateJavaScript("window.dispatchEvent(new Event('blur'))")
    }
}
