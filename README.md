# Agy File Manager

独立于 `agy-powertools` 运行的 Antigravity Sidecar 文件树插件，源码保存在 `~/Documents/agy-file-manager`（脱离 `~/.gemini`，防止彻底清理配置目录时丢失），运行副本安装于 `~/.gemini/config/plugins/agy-file-manager`，`agy-powertools` 升级或卸载均不会覆盖本插件。

## 功能
- **多入口呼出**：
  - **右上角标题栏快捷入口**：「文件树」按钮一键展开/收起右侧文件树抽屉；
  - **左侧项目更多菜单（`⋮`）入口**：新增「在文件树中打开」（Open in File Tree），直接切换到对应项目的真实目录；
  - **Sidecar 原生辅助面板**：支持在辅助栏以标准 Sidecar 视图打开。
- **工作区文件树**：自动识别当前会话工作区与全部本地项目（也支持手动打开任意本地目录），懒加载展开、文件名搜索、切换显示 `.*` 隐藏文件、拖拽调整面板宽度。
- **文件预览**：
  - 文本与代码：带行号预览，点击 / `Shift+点击` 行号选择行范围（`#Lstart-Lend`）；
  - Markdown：支持源码视图与渲染视图切换；
  - 图片：内联预览；二进制 / 超大文件安全提示。
- **一键插入会话框（双保险）**：
  - 调试端口（`DevToolsActivePort`）就绪时，直接将 `@文件`、`@目录`、`#Lstart-Lend`、代码片段或图片/PDF 媒体附件插入当前对话输入框；
  - 未检测到调试端口时，Sidecar 面板自动展示引导横幅（支持**带调试端口重启**或复制启动命令，且不与 `agy-powertools` 抢占冷启动），点击插入时自动将 `@路径`/代码片段复制到剪贴板，按 `Cmd+V` 即可粘贴。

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
