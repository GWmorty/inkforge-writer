# 更新日志

## [v0.5.5](https://github.com/GWmorty/inkforge-writer/releases/tag/v0.5.5)

Windows x64 · [安装版](https://github.com/GWmorty/inkforge-writer/releases/download/v0.5.5/InkForge-Writer-0.5.5-setup.exe) · [便携版](https://github.com/GWmorty/inkforge-writer/releases/download/v0.5.5/InkForge-Writer-0.5.5-portable.exe)

本次公开版本包含 v0.5.4 的保存修复和 v0.5.5 的新功能。

### 从多本书整理出原创选题

进入「选材拆书 → 批量研读」，多选 TXT 或 Markdown 文件。软件按内容去重，支持 UTF-8 和 GBK。选择范围、填写创作要求，确认模型和预计调用次数后开始研读。

- **快速取样**每本最多读取 12,000 字。长书从开头、中间、结尾各取 4,000 字。
- **全文研读**每 12,000 字分一段，逐段更新笔记。可暂停后继续，复用同一范围的已读笔记。
- 完成后可以回看逐书笔记、跨书写作规律和三个原创方案。点击「使用此选题建书」进入向导。

导入只在本机进行。使用云端模型研读时，所选材料或笔记会发送给配置的服务商，可能产生费用。请使用有权处理的文本。

### 精细拆写与长篇续写

- 从「章节规划」开始拆细纲、生成、续写、重写或最小改动修订后，可在任务中心查看进度。点击「查看结果」回到原章节，确认草稿后覆盖或追加正文。写入前自动创建快照。
- 写作区移除了顶部章节标签栏。通过左侧目录切章，保留光标、滚动位置记忆和分屏对照。
- 「一键全书拆读」仍默认单路，长篇最多抽取 16 段。可在「参考作品」开启双路并行，遇到限流时等待后改为单路重试。需要逐段覆盖原文时，请选「批量研读 → 全文研读」。

### 保存与恢复

- 连续编辑时按顺序写入版本。保存失败会阻止切换作品或正常退出，可重试或导出正文副本。
- 工作台可打开指定的未完成拆书记录，任务中心可返回对应的作品和功能页。模型快照失效时提示重新确认。

### 下载校验

两个 Windows 文件均未签名。可用 PowerShell 的 `Get-FileHash -Algorithm SHA256 文件路径` 核对下载文件。

| Windows x64 | SHA-256 |
| --- | --- |
| 安装版 | `00201f97227d7bd3137967681674a5ffa4965104ce80c6c4c9eaff0fdb60bd6f` |
| 便携版 | `e4b69622ca171073aa1bdc978d2377c0616792cce4eda3665fbacc444f5ba1a9` |

## 历史版本

[v0.5.3](https://github.com/GWmorty/inkforge-writer/releases/tag/v0.5.3) · [v0.4.6](https://github.com/GWmorty/inkforge-writer/releases/tag/v0.4.6) · [v0.4.3](https://github.com/GWmorty/inkforge-writer/releases/tag/v0.4.3)
