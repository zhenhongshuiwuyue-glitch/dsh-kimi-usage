# dsh-kimi-usage

DeepSeek Harness web 插件：读取**本地 Kimi Code CLI 的 OAuth 凭据**，查询 Kimi For Coding 套餐用量，显示在输入框下方状态栏 —— 和你在本地 `kimi` CLI 里看到的用量一致。

## 展示内容

```
● Kimi · 5小时 3% 4h26m · 7天 10% 2d15h · 中级版 Allegro · 刚刚
```

- **5小时**：5 小时滚动窗口的已用百分比 + 重置倒计时（`limits[0].detail`）
- **7天**：每周配额的已用百分比 + 重置倒计时（`usage`）
- **会员等级**：`user.membership.level`（LEVEL_INTERMEDIATE → 中级版 Allegro 等）
- **N分钟前**：上次实际查询接口的时间
- 百分比颜色：<70% 绿 / 70–90% 橙 / ≥90% 红
- **点击状态栏** = 强制刷新（穿透缓存）

## 工作原理

| 半区 | 职责 |
| --- | --- |
| Host | 读 `~/.kimi-code/credentials/kimi-code.json`（兼容 `~/.kimi/...`）；access_token 临期（<60s）时自动 refresh 并原子写回凭据文件；GET `api.kimi.com/coding/v1/usages`；60 秒缓存；注册 `/dsh-kimi-usage/status` route |
| Client | 在 `conversation.composer.dock` 槽位渲染状态栏，3 秒轮询该 route |

关键口径：

- 凭据与本地 Kimi Code CLI **共用同一份文件**，不需要在 DSH 里另配 API key。
- access_token 有效期只有 15 分钟，插件会自动刷新（`auth.kimi.com/api/oauth/token`，client_id 与官方 CLI 相同），refresh_token 轮换也会写回文件。
- 接口只给配额与重置时间，不返回金额（订阅制）。
- 接口是逆向所得（未公开文档），可能随时变动。

## 安装

### 一键安装（Windows）

```powershell
git clone https://github.com/zhenhongshuiwuyue-glitch/dsh-kimi-usage.git
pwsh ./dsh-kimi-usage/install.ps1          # 可先 -DryRun 预览
```

脚本会自动完成下面的手动步骤（junction + 依赖 + bundles + pnpm install + 校验）。

### 手动安装

在 `~/.dsh/profiles/web/package.json` 中（注意：pnpm 的 `file:` 协议对含中文/盘符的绝对路径解析有 bug，建议用 `link:` + junction，或把仓库 clone 到 ASCII 路径后用相对 `file:`）：

```jsonc
{
  "dependencies": {
    "dsh-kimi-usage": "link:../../plugins/dsh-kimi-usage" // 指向本仓库（可经 junction）
  },
  "dsh": { "profile": { "bundles": [/* ... */, "dsh-kimi-usage"] } }
}
```

然后：

```bash
cd ~/.dsh/profiles/web && pnpm install
# 重启 DSH（pm2 restart dsh-web 或你的启动方式），硬刷新页面
```

## 前置条件

- 本机已安装并登录 Kimi Code CLI（`~/.kimi-code/credentials/kimi-code.json` 存在）。
- DeepSeek Harness 已初始化 web profile。
- Node.js ≥ 20。

## 卸载

1. 从 `~/.dsh/profiles/web/package.json` 的 `dsh.profile.bundles` 移除 `"dsh-kimi-usage"`；
2. 移除 `dependencies` 里的 `"dsh-kimi-usage"`；
3. `cd ~/.dsh/profiles/web && pnpm install`；
4. 重启 DSH。

## Troubleshooting

| 现象 | 原因与处理 |
| --- | --- |
| 显示「Kimi 用量不可用：未找到 Kimi Code 凭据」 | 本机没登录 Kimi Code CLI；先在终端运行 `kimi` 登录 |
| 显示「refresh_token 已被拒绝」 | 登录态失效；在终端运行 `kimi` 重新登录一次即可 |
| 数字和 kimi CLI 里略有差异 | 插件有 60 秒缓存；点击状态栏强制刷新 |

## License

MIT
