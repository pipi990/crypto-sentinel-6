# Crypto Sentinel 6

六智能体加密货币行情监控与模拟交易系统。默认监控 Binance 现货 BTCUSDT、ETHUSDT，5 分钟扫描一次。

## 六个模块
1. 行情监控：读取公开行情、24h涨跌。
2. 技术分析：EMA20/EMA50、RSI14。
3. 新闻情报：明确标记未接入，不虚构新闻。
4. 市场情绪：用24h涨跌和成交量比率作为代理指标，不宣称是真实资金流/社媒情绪。
5. 风险控制：仅多头模拟、单笔虚拟本金10%、止损2.5%、止盈5%、不加杠杆。
6. 总指挥：交叉验证规则后生成 BUY/HOLD。

## 重要限制
- 只调用 Binance 无需密钥的公开市场数据接口。
- 不连接交易所账户，不会下真实订单。
- 首版规则只是工程基线，不是经过验证的盈利策略。信号置信评分不是统计胜率。
- 初始模拟资金 10,000 USDT。KV 保存状态；删除 KV 会重置模拟账户。
- 新闻源、链上数据、真实社交情绪分析尚未接入。

## 免费部署（Cloudflare Workers + KV）
1. 在 Cloudflare 创建 Workers 项目，选择免费 Workers 计划。
2. 创建一个 KV Namespace，名称例如 `CRYPTO_SENTINEL_STATE`。
3. 把 KV Namespace ID 填入 `wrangler.toml` 的 `id`。
4. 上传本项目文件或用 Wrangler 部署。
5. 在 Worker 的 Settings → Variables and Secrets 添加：
   - `TELEGRAM_BOT_TOKEN`：BotFather 给你的机器人 Token（Secret）
   - `TELEGRAM_CHAT_ID`：你和机器人私聊的 chat ID，或群组 chat ID（普通变量）
6. 部署后访问 `/health` 检查；访问 `/scan` 手动跑一次；访问 `/status` 查看模拟账户。
7. Cron Trigger 每5分钟运行一次。Cloudflare Cron 使用 UTC。

## Telegram 首次获取 chat_id
先给自己的机器人发送 `/start`，再用 Telegram Bot API 的 `getUpdates` 查看返回 JSON 中 `message.chat.id`。不要把 Bot Token 发给任何人或贴到公开仓库。设置 Secret 后可删除本地临时记录。

## 免费额度注意
Cloudflare Workers 免费计划有请求数、CPU和Cron数量限制；本项目每次扫描只请求两组行情和一个可选Telegram通知。若免费计划额度或区域访问受限，需要调整频率或数据源。

## 下一阶段
- 增加回测、手续费和滑点模型。
- 新闻RSS源与事件分类。
- 统计胜率、盈亏比、最大回撤，至少积累30天模拟记录后再评估。
- 增加策略版本号和防重复下单锁。
