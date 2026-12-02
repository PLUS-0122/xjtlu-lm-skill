# XJTLU Learning Mall Skill

一个非官方的 Windows Codex 技能。在聊天里说「连接 LM，列出我的课程」，Agent 会在需要时显示西浦统一登录窗口，认证完成后自动继续。也可以发来 LM 作业页面链接，让 Agent 下载教师发布的附件。

## 安装

Windows 需要 Node.js 22.12 或更高版本、Microsoft Edge 和系统自带的 64 位 .NET Framework 4.x 编译器。

**从 GitHub 安装。** 把下面这句话发给 Codex。

> 请从 https://github.com/PLUS-0122/xjtlu-lm-skill 的根目录安装技能，命名为 xjtlu-lm，并按锁文件装好依赖。

技能安装器的路径参数为 `--path . --name xjtlu-lm`。安装完成后可以直接说「连接 LM，列出我的课程」。

**从 ZIP 安装。** 将压缩包发给 Codex，并说「请把里面的 `xjtlu-lm` 文件夹装到我的个人技能目录，并装好依赖」。技能目录顶层应直接包含 `SKILL.md`、`run.mjs` 和 `package-lock.json`。首次使用需要从 npm 获取锁定的依赖。

## 在 Agent 中使用

在已接入本项目技能的 Codex 中，可以直接说「连接 LM，列出我的课程」或「下载 AIP CW2」。Agent 会按需启动连接并完成原请求。已有可用会话时，操作全程在后台运行。需要认证时会显示学校登录页，登录成功后专用 Edge 窗口自动收起。主动关闭待登录窗口会取消此次操作。要退出后台服务，对 Agent 说「断开 LM」。

聊天入口优先复用已有直连授权。通过学校窗口登录时，由专用 Edge 进程保管会话。扩展从后台读取课程和附件，文件直接保存到本地。下文的命令供手动使用和开发调试。

在 Windows 上，默认命令由 Node.js 直接通过 HTTPS 访问西浦 Learning Mall。查课和下载按需运行，完成后进程退出。关闭 Edge 或重启电脑后，CLI 可以继续使用学校仍认可的会话。需要 Node.js 22.12 或更高版本。

## 手动使用直连 CLI（可选）

聊天入口会自动处理认证。只在需要手动调试直连 CLI 时使用下面的命令。

| 学校登录方式 | 在本机 PowerShell 运行 |
|---|---|
| 可以在 Learning Mall 登录页直接用 Moodle 站内账号密码登录 | `node bin/lm.js login` |
| 平时点 “Log in with XJTLU Account” 使用统一认证，且已有本人有效的 MoodleSession | `node bin/lm.js login --session` |

第一种方式在终端提示输入账号和密码，仅向学校登录页面提交一次。第二种方式在本机终端提示输入本人授权给 CLI 的 MoodleSession 值，输入时隐藏。请在自己的终端输入，勿把它发到聊天中。绑定成功后，CLI 用 Windows 的 DPAPI 加密保存该会话，只能由同一 Windows 用户在该计算机上解密。密码不保存。学校要求统一认证或额外验证时，需由本人完成。认证失效时命令会返回状态，重新绑定由你发起。

## 查课与下载

```powershell
node bin/lm.js status --json
node bin/lm.js courses --json
node bin/lm.js download-assignment <作业页面的数字ID> "./下载资料/作业附件" --json
```

`status` 通过学校个人首页核验登录状态。返回的 `transport: "http"` 表示直连模式，`stage: "login_required"` 表示需要绑定或重新认证。受保护的查询在认证失效时返回 `authrequired` 和非零退出码。

`download-assignment` 接受作业页面 URL 中的数字 `id`，下载教师附在作业简介里的文件。每个文件上限为 12 MiB。同名且内容相同的文件可以重复下载，同名但内容不同的文件会得到保留。

`node bin/lm.js close` 清除 CLI 保存在本机的直连会话。脚本也可通过进程环境变量 `LM_MOODLE_SESSION` 临时提供本人会话。查课与下载不会持久保存环境变量中的值。`LM_HOME` 可指定 CLI 配置目录，默认是用户主目录中的 `.lmcore`。

## 旧版 Edge 模式

需要继续使用旧版 Edge 专用会话时，在命令后加 `--browser`。例如 `node bin/lm.js courses --browser` 使用原有会话，`node bin/lm.js close --browser` 停止该服务。只有主动运行 `node bin/lm.js login --browser` 才可能打开专用 Edge 窗口。升级前已启动的旧服务与直连模式独立。

## 验证

`npm.cmd test` 在本机模拟学校站点，覆盖原生表单、需要统一认证、跨进程恢复登录、课程分页、附件下载、重复运行与会话过期。Windows 上还会验证 DPAPI 加密保存。`npm.cmd run test:agent` 通过实际技能入口及无头 Edge 验证登录恢复和后台下载。`npm.cmd run test:windows` 单独测试旧版 Edge 模式，会打开测试窗口。

## 制作发布包

在仓库根目录运行 `python scripts/pack_skill.py`，可在 `dist` 中得到一个能单独安装的技能 ZIP。打包清单列在脚本中。
