import Foundation
import UniformTypeIdentifiers
import WebKit

/// Hands the page its files out of the app itself, at marathonstore://localhost/. A path that is not a file is a screen of the
/// app and gets index.html, the same rule the website's hosting has.
final class AppFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "marathonstore"
    static let home = URL(string: "marathonstore://localhost/")!
    private let root = Bundle.main.bundleURL.appendingPathComponent("web", isDirectory: true).standardizedFileURL
    private static let types = ["js": "text/javascript", "mjs": "text/javascript", "css": "text/css", "html": "text/html",
                                "json": "application/json", "woff2": "font/woff2", "webp": "image/webp", "svg": "image/svg+xml",
                                "wasm": "application/wasm"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        var file = root.appendingPathComponent(url.path).standardizedFileURL
        var isFolder: ObjCBool = false
        let found = FileManager.default.fileExists(atPath: file.path, isDirectory: &isFolder) && !isFolder.boolValue
        guard file.path == root.path || file.path.hasPrefix(root.path + "/") else { return task.didFailWithError(URLError(.noPermissionsToReadFile)) }
        if !found {
            // A missing script or picture must fail as one, not arrive as a web page.
            guard file.pathExtension.isEmpty else { return answer(task, url, 404, "text/plain", Data()) }
            file = root.appendingPathComponent("index.html")
        }
        guard let data = try? Data(contentsOf: file, options: .mappedIfSafe) else { return answer(task, url, 404, "text/plain", Data()) }
        let ext = file.pathExtension.lowercased()
        answer(task, url, 200, Self.types[ext] ?? UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream", data)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {} // every answer is given in full, at once

    private func answer(_ task: WKURLSchemeTask, _ url: URL, _ status: Int, _ type: String, _ data: Data) {
        let text = type.hasPrefix("text/") || type == "application/json"
        let head = ["Content-Type": text ? type + "; charset=utf-8" : type, "Content-Length": String(data.count), "Cache-Control": "no-cache"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: head)!)
        task.didReceive(data)
        task.didFinish()
    }
}
