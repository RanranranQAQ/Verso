import AppKit

// Installs only the bundled host, for one explicitly selected unpacked folder.
let fm = FileManager.default
let app = NSApplication.shared
app.setActivationPolicy(.regular)
app.activate(ignoringOtherApps: true)

@discardableResult
func show(_ title: String, _ text: String, _ action: String = "好", cancel: Bool = false) -> Bool {
    let alert = NSAlert()
    alert.messageText = title
    alert.informativeText = text
    alert.addButton(withTitle: action)
    if cancel { alert.addButton(withTitle: "取消") }
    return alert.runModal() == .alertFirstButtonReturn
}
let bundle = Bundle.main.bundleURL
let resources = Bundle.main.resourceURL!
var folder = bundle.deletingLastPathComponent().appendingPathComponent("Verso")
func validFolder(_ folder: URL) -> Bool {
    guard let bytes = try? Data(contentsOf: folder.appendingPathComponent("manifest.json")),
          let manifest = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any]
    else { return false }
    return manifest["name"] as? String == "Verso" && manifest["manifest_version"] as? Int == 3
}
if !validFolder(folder) {
    let picker = NSOpenPanel()
    picker.message = "请选择在 Chrome 中加载的 Verso 扩展文件夹。"
    picker.canChooseDirectories = true
    picker.canChooseFiles = false
    guard picker.runModal() == .OK, let target = picker.url else { exit(0) }
    folder = target
}
guard validFolder(folder) else {
    show("没有找到 Verso", "请选中含有 Verso 的 manifest.json 的文件夹。")
    exit(1)
}
let paths = ["/opt/homebrew/bin","/usr/local/bin","/usr/bin","/bin"]
guard let node = paths.map({$0 + "/node"}).first(where: {fm.isExecutableFile(atPath:$0)}) else {
    if show("请先安装 Node.js", "安装 Node.js 24 后，重新打开本助手。", "前往 Node.js 官网", cancel:true) {
        NSWorkspace.shared.open(URL(string:"https://nodejs.org/zh-cn/download")!)
    }
    exit(1)
}
guard show("安装 Verso 连接助手", "为当前用户安装或更新 Chrome 本机组件，仅允许以下扩展连接。\n\n" + folder.path + "\n\n助手按需运行。ChatGPT 登录凭据将保存在当前用户的应用支持目录。", "安装", cancel:true) else { exit(0) }
let process = Process()
process.executableURL = URL(fileURLWithPath: node)
process.arguments = [resources.appendingPathComponent("scripts/install-native.mjs").path, "--folder", folder.path]
process.environment = ["PATH":(paths+[fm.homeDirectoryForCurrentUser.path+"/.local/bin"]).joined(separator:":"),
                       "HOME":fm.homeDirectoryForCurrentUser.path,"VERSO_PACKAGED":"1"]
do {
    try process.run()
    process.waitUntilExit()
    if process.terminationStatus == 0 {
        show("连接助手已安装", "打开 Verso 设置，在「模型连接」中点击「重新检测」，然后登录 ChatGPT。")
        exit(0)
    }
} catch {}
show("安装未完成", "请检查 Node.js 版本与文件夹权限。推荐安装 Node.js 24 后重试。")
exit(1)
