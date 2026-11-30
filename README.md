# Agy File Manager

独立于 `agy-powertools` 运行的 Antigravity Sidecar 文件树插件，源码保存在 `~/Documents/agy-file-manager`（脱离 `~/.gemini`，防止彻底清理配置目录时丢失），运行副本安装于 `~/.gemini/config/plugins/agy-file-manager`，`agy-powertools` 升级或卸载均不会覆盖本插件。

## 功能
- **工作区文件树**：自动跟随当前会话工作区（也支持手动打开任意本地目录），懒加载展开、文件名搜索、切换显示 `.*` 隐藏文件。
- **文件预览**：
  - 文本与代码：带行号预览，点击 / `Shift+点击` 行号选择行范围（`#Lstart-Lend`）；
  - Markdown：支持源码视图与渲染视图切换；
  - 图片：内联预览；二进制 / 超大文件安全提示。
- **一键插入会话框（双保险）**：
  - 调试端口（`DevToolsActivePort`）就绪时，通过独立 CDP 桥接直接将 `@文件`、`@目录`、`#Lstart-Lend`、代码片段或图片/PDF 媒体附件插入当前对话输入框；
  - 未检测到调试端口时，界面自动展示引导横幅（支持**带调试端口重启**或复制启动命令，且不与 `agy-powertools` 抢占冷启动），点击插入时自动将 `@路径`/代码片段复制到剪贴板，按 `Cmd+V` 即可粘贴。

## 安装与卸载
```sh
sh ./install.sh
```

卸载：
```sh
sh ./uninstall.sh
```

## 测试
```sh
npm test
```
