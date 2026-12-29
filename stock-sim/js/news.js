(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  const POOLS = {
    fedChair: ['霍华德·格雷', '艾琳·沃克', '马尔科姆·里德', '克莱尔·本森'],
    bojGov: ['黑田真一', '高桥健太', '松井悠介', '渡边直树'],
    country: ['北境联邦', '阿卡迪亚共和国', '红海走廊国', '南洋联盟', '东欧克罗尼亚', '中东沙海国'],
    bank: ['盛世商业银行', '硅谷先锋银行', '大西洋信托银行', '凯旋投资银行', '瑞兰联合银行'],
    regionCity: ['东海道沿海', '关西海槽', '九州外海', '北海岸工业带'],
    regulator: ['联邦贸易监管署', '星港金融管理局', '香江证券监管会', '环太平洋竞争委员会'],
    oilGroup: ['沙海产油国组织', '北极能源联盟', '泛欧佩亚能源理事会'],
    bps: ['25', '50', '75'],
    pctSmall: ['0.3', '0.4', '0.5', '0.6'],
    pctMed: ['8', '12', '15', '18', '22'],
    pctBig: ['25', '30', '40', '50'],
    billion: ['180', '260', '340', '480', '620']
  };

  function fillTemplate(str, rng, extra) {
    return str.replace(/\{(\w+)\}/g, function (_, key) {
      if (extra && extra[key] !== undefined) return extra[key];
      const pool = POOLS[key];
      return pool ? rng.pick(pool) : key;
    });
  }

  // At least 40 rich templates (52 templates covering all categories)
  // Impacts calibrated to realistic index moves:
  // Sev 1-2: 0.15%-0.45%, Sev 3: 0.45%-0.90%, Sev 4: 1.2%-2.2%, Sev 5: 3.5%-6.5%
  const NEWS_TEMPLATES = [
    // === 1. 联邦储备委员会 (Fed-style) ===
    {
      id: 'fed_hike_surprise',
      cat: '央行',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 45,
      volBoost: 0.50,
      regimeBias: { BEAR: 0.0018, CRISIS: 0.0004 },
      impacts: { NQX: -0.022, SPR: -0.015, DJW: -0.011, TKX: -0.008, HSX: -0.014, FX_USD: 0.008, 'FDU/TKY': 0.005, CRYPTO: -0.045 },
      headline: '联邦储备委员会意外宣布加息{bps}个基点，措辞严厉',
      body: '联邦储备委员会主席{fedChair}强调通胀黏性超预期，市场对高利率维持更长时间的担忧迅速升温，成长股与科技板块承压。'
    },
    {
      id: 'fed_cut_surprise',
      cat: '央行',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      overshoot: true,
      halfLife: 45,
      volBoost: 0.45,
      regimeBias: { BULL: 0.0022, CRISIS: -0.0010 },
      impacts: { NQX: 0.024, SPR: 0.016, DJW: 0.012, TKX: 0.010, HSX: 0.015, FX_USD: -0.009, 'FDU/TKY': -0.005, CRYPTO: 0.055 },
      headline: '联邦储备委员会超预期降息{bps}个基点，释放宽松信号',
      body: '联邦储备委员会宣布下调基准利率并表示将全力护航经济软着陆，全球风险资产集体拉升，科技指数领涨。'
    },
    {
      id: 'fed_pause_hawkish',
      cat: '央行',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 25,
      volBoost: 0.18,
      impacts: { NQX: -0.007, SPR: -0.005, DJW: -0.003, HSX: -0.004, FX_USD: 0.004, CRYPTO: -0.020 },
      headline: '联邦储备委员会意外暂停降息步伐，点阵图偏向鹰派',
      body: '{fedChair}在新闻发布会上表示尚未看到通胀稳步回到目标区间的充分证据，短期利率期货随之下挫。'
    },
    {
      id: 'fed_hawkish_speech',
      cat: '央行',
      severity: 2,
      sentiment: -1,
      rumorable: false,
      halfLife: 18,
      volBoost: 0.06,
      impacts: { NQX: -0.0035, SPR: -0.0022, DJW: -0.0016 },
      headline: '联邦储备委员会官员发表鹰派讲话，警告金融条件过于宽松',
      body: '多位货币政策委员暗示年内缩表节奏不会放缓，债市收益率走高令高估值成长股承压。'
    },
    {
      id: 'fed_dovish_speech',
      cat: '央行',
      severity: 2,
      sentiment: 1,
      rumorable: false,
      halfLife: 18,
      volBoost: 0.06,
      impacts: { NQX: 0.0038, SPR: 0.0024, DJW: 0.0018, HSX: 0.0025 },
      headline: '联邦储备委员会主席{fedChair}释放鸽派信号，称政策已具充分限制性',
      body: '市场迅速上调未来两个季度降息概率，科技与成长板块买盘涌入。'
    },

    // === 2. 东瀛央行 (BOJ-style) & 日元 ===
    {
      id: 'boj_hike',
      cat: '东瀛央行',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 40,
      volBoost: 0.45,
      impacts: { TKX: -0.025, NQX: -0.007, SPR: -0.005, HSX: -0.009, 'FDU/TKY': -0.022 },
      headline: '东瀛央行意外收紧货币政策，引发套息交易剧烈平仓',
      body: '东瀛央行行长{bojGov}宣布上调政策利率并缩减购债规模，日元飙升导致出口板块重挫，全球流动性短期抽紧。'
    },
    {
      id: 'boj_hold_dovish',
      cat: '东瀛央行',
      severity: 2,
      sentiment: 1,
      rumorable: false,
      halfLife: 20,
      volBoost: 0.08,
      impacts: { TKX: 0.0055, HSX: 0.002, 'FDU/TKY': 0.008 },
      headline: '东瀛央行维持超宽松立场，行长{bojGov}重申耐心观察薪资通胀',
      body: '宽松预期延续推动日元温和走弱，东瀛225出口权重大幅走强。'
    },
    {
      id: 'yen_plunge_export',
      cat: '外汇',
      severity: 2,
      sentiment: 1,
      rumorable: false,
      halfLife: 20,
      volBoost: 0.07,
      impacts: { TKX: 0.005, auto_jp: 0.012, industrial_jp: 0.009 },
      headline: '日元汇率急跌破关键整数关口，出口型制造企业迎盈利上修',
      body: '外资回流东瀛股市，汽车与重工精密制造板块率先领涨。'
    },
    {
      id: 'yen_surge_carry',
      cat: '外汇',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 28,
      volBoost: 0.20,
      impacts: { TKX: -0.0095, NQX: -0.0035, SPR: -0.0025, auto_jp: -0.015 },
      headline: '日元盘中暴涨逾2%，东瀛财务省疑似入市干预汇率',
      body: '汇率剧烈波动迫使杠杆套息资金紧急减仓，东瀛225指数与高Beta科技股同步回落。'
    },

    // === 3. 通胀与就业宏观数据 ===
    {
      id: 'cpi_hot',
      cat: '宏观数据',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 30,
      volBoost: 0.22,
      impacts: { NQX: -0.0085, SPR: -0.006, DJW: -0.0045, TKX: -0.003, HSX: -0.005, FX_USD: 0.006, CRYPTO: -0.025 },
      headline: '核心CPI通胀同比反弹超预期{pctSmall}个百分点，降息预期受挫',
      body: '服务业与居住分项顽固上涨，美债收益率全线跳涨，大盘遭遇抛售。'
    },
    {
      id: 'cpi_cool',
      cat: '宏观数据',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 30,
      volBoost: 0.18,
      impacts: { NQX: 0.0085, SPR: 0.006, DJW: 0.0045, TKX: 0.0035, HSX: 0.005, FX_USD: -0.005, CRYPTO: 0.025 },
      headline: '月度CPI通胀全面降温低于预期，市场重燃宽松憧憬',
      body: '核心商品与服务通胀同步回落，风险偏好显著回升。'
    },
    {
      id: 'ppi_spike',
      cat: '宏观数据',
      severity: 2,
      sentiment: -1,
      rumorable: false,
      halfLife: 18,
      volBoost: 0.06,
      impacts: { DJW: -0.003, SPR: -0.0025, NQX: -0.003, industrial: -0.008 },
      headline: '生产者价格指数(PPI)环比跳升，上游成本压力重现',
      body: '原材料与运输成本攀升引发制造业毛利率担忧。'
    },
    {
      id: 'jobs_strong',
      cat: '宏观数据',
      severity: 2,
      sentiment: 1,
      rumorable: false,
      halfLife: 20,
      volBoost: 0.07,
      impacts: { DJW: 0.0038, SPR: 0.0035, NQX: 0.0028, consumer: 0.009 },
      headline: '月度就业报告稳健超预期，薪资增速温和显示经济韧性',
      body: '强劲的劳动力市场缓解衰退担忧，周期与消费蓝筹获得资金青睐。'
    },
    {
      id: 'jobs_weak',
      cat: '宏观数据',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 30,
      volBoost: 0.20,
      regimeBias: { BEAR: 0.0010 },
      impacts: { SPR: -0.007, DJW: -0.007, NQX: -0.0065, TKX: -0.0045, HSX: -0.0055 },
      headline: '失业率意外跳升、新增就业大幅不及预期，衰退交易升温',
      body: '劳动力市场降温速度超出市场预期，周期股与金融股领跌大盘。'
    },

    // === 4. 战争 / 地缘冲突 / 停火 ===
    {
      id: 'geo_war_outbreak',
      cat: '地缘政治',
      severity: 5,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 75,
      volBoost: 0.95,
      regimeBias: { BEAR: 0.0025, CRISIS: 0.0025 },
      impacts: { NQX: -0.048, SPR: -0.040, DJW: -0.036, TKX: -0.044, HSX: -0.052, defense: 0.050, energy: 0.038, FX_USD: 0.010, 'FDU/TKY': -0.016, CRYPTO: -0.060 },
      headline: '突发：{country}爆发大规模军事冲突，全球避险情绪瞬间引爆',
      body: '地区局势骤然升级导致能源运输要道面临封锁风险，全球股市遭遇恐慌性抛售，防务与能源板块逆势大涨。'
    },
    {
      id: 'geo_shipping_crisis',
      cat: '地缘政治',
      severity: 3,
      sentiment: -1,
      rumorable: true,
      halfLife: 30,
      volBoost: 0.18,
      impacts: { DJW: -0.0055, SPR: -0.0045, TKX: -0.0075, HSX: -0.007, energy: 0.014 },
      headline: '{country}附近关键航运水道遇袭，国际集装箱运价飙升',
      body: '多艘商船被迫绕行，全球制造业供应链面临延误与运费暴涨双重冲击。'
    },
    {
      id: 'geo_escalation',
      cat: '地缘政治',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      halfLife: 45,
      volBoost: 0.50,
      regimeBias: { BEAR: 0.0012, CRISIS: 0.0008 },
      impacts: { NQX: -0.020, SPR: -0.017, DJW: -0.015, TKX: -0.019, HSX: -0.023, defense: 0.028 },
      headline: '{country}边境摩擦升级并宣布进入战备状态，风险资产承压',
      body: '外交斡旋陷入僵局，机构资金加速撤离高风险资产转向现金与避险品种。'
    },
    {
      id: 'geo_ceasefire',
      cat: '地缘政治',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      halfLife: 45,
      volBoost: 0.35,
      regimeBias: { BULL: 0.0020, CRISIS: -0.0015 },
      impacts: { NQX: 0.020, SPR: 0.017, DJW: 0.015, TKX: 0.020, HSX: 0.022, defense: -0.022, energy: -0.016 },
      headline: '{country}冲突各方达成全面停火协议，全球股市迎来强势反弹',
      body: '地缘风险溢价迅速回吐，航空、工业与新兴市场资产全面回暖。'
    },
    {
      id: 'geo_summit_thaw',
      cat: '地缘政治',
      severity: 2,
      sentiment: 1,
      rumorable: false,
      halfLife: 20,
      volBoost: 0.06,
      impacts: { SPR: 0.003, DJW: 0.0032, HSX: 0.0055, TKX: 0.004 },
      headline: '多边高层外交会谈释放积极信号，跨洋经贸沟通机制重启',
      body: '外部环境预期改善提振亚太与跨国蓝筹股表现。'
    },

    // === 5. 疫情与公共卫生 ===
    {
      id: 'pandemic_shock',
      cat: '公共卫生',
      severity: 5,
      sentiment: -1,
      rumorable: true,
      overshoot: false,
      halfLife: 85,
      volBoost: 1.05,
      regimeBias: { BEAR: 0.0030, CRISIS: 0.0035 },
      impacts: { NQX: -0.044, SPR: -0.050, DJW: -0.052, TKX: -0.048, HSX: -0.058, healthcare: 0.042, consumer: -0.048 },
      headline: '突发：新型高传染性呼吸道病毒在全球多地扩散，国际卫生组织拉响最高警报',
      body: '多国紧急收紧跨境流动并讨论限制措施，消费、航空与周期板块暴跌，医药股逆势大涨。'
    },
    {
      id: 'health_alert_local',
      cat: '公共卫生',
      severity: 3,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 28,
      volBoost: 0.18,
      impacts: { HSX: -0.0085, TKX: -0.0065, SPR: -0.0045, DJW: -0.0045, healthcare: 0.014 },
      headline: '{country}出现聚集性变异株病例，市场担忧区域性消费受阻',
      body: '医疗检测与医药股走强，旅游零售板块短线承压。'
    },
    {
      id: 'vaccine_breakthrough',
      cat: '公共卫生',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      halfLife: 45,
      volBoost: 0.35,
      regimeBias: { BULL: 0.0020, CRISIS: -0.0015 },
      impacts: { DJW: 0.019, SPR: 0.017, NQX: 0.014, TKX: 0.017, HSX: 0.020, healthcare: 0.026 },
      headline: '广谱抗病毒特效疗法三期临床有效率超90%，经济复苏预期大振',
      body: '公共卫生风险显著缓解，线下消费与工业蓝筹全面大涨。'
    },

    // === 6. 关税与贸易战 ===
    {
      id: 'tariff_escalation',
      cat: '贸易政策',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 50,
      volBoost: 0.50,
      regimeBias: { BEAR: 0.0015, CRISIS: 0.0005 },
      impacts: { DJW: -0.018, SPR: -0.016, NQX: -0.019, TKX: -0.021, HSX: -0.026, industrial: -0.022 },
      headline: '跨洋贸易摩擦升级：宣布对价值{billion}亿美元商品加征{pctBig}%关税',
      body: '贸易伙伴随即宣布对等反制清单，跨国工业、半导体供应链与亚洲出口股遭遇集中抛压。'
    },
    {
      id: 'tariff_truce',
      cat: '贸易政策',
      severity: 3,
      sentiment: 1,
      rumorable: true,
      halfLife: 32,
      volBoost: 0.18,
      impacts: { DJW: 0.007, SPR: 0.0065, NQX: 0.0075, TKX: 0.0085, HSX: 0.011 },
      headline: '双边经贸代表团达成阶段性关税减免协议，贸易阴霾消散',
      body: '制造业与跨境电商板块大幅走强，亚洲市场率先领涨。'
    },
    {
      id: 'export_controls',
      cat: '贸易政策',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      halfLife: 28,
      volBoost: 0.18,
      impacts: { NQX: -0.0075, HSX: -0.0085, TKX: -0.0055, tech_semi: -0.024 },
      headline: '高端芯片与精密制造设备出口管制范围扩大',
      body: '半导体设备商与算力芯片板块盘中跳水，机构重新评估海外订单增速。'
    },

    // === 7. 能源与油价冲击 ===
    {
      id: 'oil_shock_up',
      cat: '能源商品',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      halfLife: 42,
      volBoost: 0.42,
      impacts: { DJW: -0.014, SPR: -0.012, NQX: -0.012, TKX: -0.016, energy: 0.040, industrial: -0.016 },
      headline: '{oilGroup}意外宣布大幅减产，国际原油单日飙升逾12%',
      body: '能源通胀二次抬头风险加剧，航空与制造业承压，油气能源板块独领风骚。'
    },
    {
      id: 'oil_pipeline_disrupt',
      cat: '能源商品',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 25,
      volBoost: 0.15,
      impacts: { DJW: -0.004, TKX: -0.005, energy: 0.020 },
      headline: '主要跨国输油管道因技术故障暂停输送，燃料期货走高',
      body: '短期能源供应趋紧推高上游油气股，下游化工与工业承压。'
    },
    {
      id: 'oil_crash_supply',
      cat: '能源商品',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 28,
      volBoost: 0.16,
      impacts: { DJW: 0.005, SPR: 0.0045, NQX: 0.004, TKX: 0.006, energy: -0.026, consumer: 0.011 },
      headline: '{oilGroup}内部配额协议破裂并启动增产，国际油价暴跌',
      body: '能源价格大幅回落显著缓解全球通胀与企业成本，消费与运输板块走强，能源股大跌。'
    },

    // === 8. 银行倒闭 / 流动性危机 / 救市 ===
    {
      id: 'bank_collapse',
      cat: '金融危机',
      severity: 5,
      sentiment: -1,
      rumorable: true,
      overshoot: false,
      halfLife: 80,
      volBoost: 1.00,
      regimeBias: { BEAR: 0.0030, CRISIS: 0.0040 },
      impacts: { SPR: -0.048, DJW: -0.044, NQX: -0.048, TKX: -0.042, HSX: -0.054, finance: -0.080 },
      headline: '突发：{bank}因严重挤兑与流动性枯竭宣告破产接管，金融传染风险蔓延',
      body: '市场恐慌情绪急剧蔓延至区域性银行与信用债市场，银行板块断崖式下跌，大盘触发剧烈抛售。'
    },
    {
      id: 'credit_crunch',
      cat: '金融危机',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      halfLife: 50,
      volBoost: 0.55,
      regimeBias: { BEAR: 0.0020, CRISIS: 0.0018 },
      impacts: { SPR: -0.020, DJW: -0.018, NQX: -0.022, HSX: -0.025, finance: -0.038 },
      headline: '商业地产违约潮冲击{bank}资本充足率，银行间拆借利率飙升',
      body: '美元与离岸资金市场出现流动性紧张信号，金融板块与高杠杆资产普遍遭抛售。'
    },
    {
      id: 'hedge_fund_blowup',
      cat: '金融危机',
      severity: 3,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 25,
      volBoost: 0.22,
      impacts: { NQX: -0.008, SPR: -0.0055, HSX: -0.0075, finance: -0.015 },
      headline: '百亿级对冲基金爆仓触发主经纪商强平，多只权重股遭甩卖',
      body: '连锁去杠杆令市场短期剧烈波动，券商与投行股承压。'
    },
    {
      id: 'bailout_liquidity',
      cat: '政策救市',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      halfLife: 50,
      volBoost: 0.45,
      regimeBias: { BULL: 0.0028, CRISIS: -0.0025 },
      impacts: { SPR: 0.024, DJW: 0.022, NQX: 0.028, TKX: 0.022, HSX: 0.028, finance: 0.038 },
      headline: '多国央行联合推出紧急流动性工具并兜底储户存款，市场恐慌骤降',
      body: '大规模定向注资迅速稳定银行间市场信心，金融与成长股暴力反弹。'
    },
    {
      id: 'fiscal_stimulus',
      cat: '政策救市',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      halfLife: 45,
      volBoost: 0.35,
      regimeBias: { BULL: 0.0022, BEAR: -0.0010 },
      impacts: { DJW: 0.018, SPR: 0.018, NQX: 0.018, HSX: 0.022, industrial: 0.030, consumer: 0.020 },
      headline: '跨年度{billion}亿美元财政基建与消费刺激法案获批',
      body: '大规模财政扩张显著提升未来两年GDP增长预期，工业与消费板块全面走强。'
    },

    // === 9. 科技突破与反垄断 ===
    {
      id: 'ai_chip_breakthrough',
      cat: '科技产业',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      halfLife: 45,
      volBoost: 0.38,
      regimeBias: { BULL: 0.0015 },
      impacts: { NQX: 0.024, SPR: 0.014, TKX: 0.012, tech_semi: 0.042, tech_ai: 0.045, tech_cloud: 0.028 },
      headline: '新一代光量子AI算力芯片架构发布，训练能效提升十倍',
      body: '算力基础设施周期再度拉长，半导体、云计算与人工智能产业链全线大涨。'
    },
    {
      id: 'quantum_cloud_milestone',
      cat: '科技产业',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 28,
      volBoost: 0.16,
      impacts: { NQX: 0.0075, SPR: 0.004, tech_cloud: 0.022, tech_ai: 0.018 },
      headline: '企业级大模型商业化落地加速，云基础设施资本开支预期上调{pctMed}%',
      body: '机构研报纷纷上调头部科技公司未来四个季度盈利预测。'
    },
    {
      id: 'ev_battery_breakthrough',
      cat: '科技产业',
      severity: 2,
      sentiment: 1,
      rumorable: false,
      halfLife: 20,
      volBoost: 0.07,
      impacts: { NQX: 0.0038, TKX: 0.0035, tech_ev: 0.022, auto_jp: 0.014 },
      headline: '全固态电池量产良率突破临界点，续航与快充迎来代际跃升',
      body: '智能电动车及上游新能源产业链获资金追捧。'
    },
    {
      id: 'antitrust_crackdown',
      cat: '监管政策',
      severity: 3,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 30,
      volBoost: 0.20,
      impacts: { NQX: -0.0095, SPR: -0.005, tech_cloud: -0.022, tech_ai: -0.018, asia_tech: -0.018 },
      headline: '{regulator}对大型科技平台发起反垄断拆分调查并拟处巨额罚款',
      body: '监管不确定性骤增导致头部科技股集体回撤，星港科技综合指数承压。'
    },
    {
      id: 'data_privacy_fine',
      cat: '监管政策',
      severity: 2,
      sentiment: -1,
      rumorable: false,
      halfLife: 18,
      volBoost: 0.06,
      impacts: { NQX: -0.0035, asia_tech: -0.010, tech_cloud: -0.009 },
      headline: '{regulator}出台严格数据合规新规，平台商业化变现短期受限',
      body: '互联网与软件服务板块小幅走低，市场消化合规成本上升影响。'
    },

    // === 10. 日本地震 & 亚洲监管 ===
    {
      id: 'japan_earthquake',
      cat: '自然灾害',
      severity: 4,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 50,
      volBoost: 0.55,
      impacts: { TKX: -0.032, HSX: -0.010, NQX: -0.007, SPR: -0.005, auto_jp: -0.040, industrial_jp: -0.036, tech_semi: -0.018 },
      headline: '突发：{regionCity}发生7.4级强烈地震，多家精密制造与晶圆厂紧急停产排查',
      body: '东瀛225指数盘中急挫，汽车与半导体关键元器件全球供应链面临短期中断评估。'
    },
    {
      id: 'japan_supply_resume',
      cat: '自然灾害',
      severity: 2,
      sentiment: 1,
      rumorable: false,
      halfLife: 20,
      volBoost: 0.07,
      impacts: { TKX: 0.0055, auto_jp: 0.014, industrial_jp: 0.012 },
      headline: '东瀛主要工业园区完成安全评估并提前恢复产线运转',
      body: '供应链担忧缓解，制造业与出口龙头展开修复行情。'
    },
    {
      id: 'asia_reg_tighten',
      cat: '亚洲监管',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 45,
      volBoost: 0.50,
      impacts: { HSX: -0.030, TKX: -0.008, SPR: -0.004, asia_tech: -0.045, finance: -0.015 },
      headline: '{regulator}发布平台经济与跨境资本监管新规，离岸市场剧烈震荡',
      body: '香江恒升指数大跌，互联网科技及离岸金融权重遭遇外资阶段性减持。'
    },
    {
      id: 'asia_reg_relax',
      cat: '亚洲监管',
      severity: 3,
      sentiment: 1,
      rumorable: true,
      halfLife: 32,
      volBoost: 0.20,
      impacts: { HSX: 0.013, TKX: 0.0045, asia_tech: 0.028, finance: 0.014 },
      headline: '香江宣布优化互联互通机制并下调股票印花税，提振亚太流动性',
      body: '南向与外资买盘同步放大，香江恒升指数强势拉升。'
    },

    // === 11. 主权债务违约与并购 ===
    {
      id: 'sovereign_default',
      cat: '主权信用',
      severity: 5,
      sentiment: -1,
      rumorable: true,
      overshoot: false,
      halfLife: 75,
      volBoost: 0.90,
      regimeBias: { BEAR: 0.0025, CRISIS: 0.0030 },
      impacts: { SPR: -0.038, DJW: -0.035, NQX: -0.042, TKX: -0.040, HSX: -0.048, finance: -0.052 },
      headline: '突发：{country}宣布暂停偿还外债并启动主权债务重组，全球信用利差飙升',
      body: '新兴市场汇率重挫，跨国银行主权敞口引发抛售潮，全球股指全线下挫。'
    },
    {
      id: 'sovereign_downgrade',
      cat: '主权信用',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 28,
      volBoost: 0.18,
      impacts: { SPR: -0.006, DJW: -0.005, NQX: -0.0065, finance: -0.012 },
      headline: '国际三大评级机构下调主要经济体主权信用展望至负面',
      body: '长期国债拍卖遇冷推高无风险利率，股债双杀拖累风险资产。'
    },
    {
      id: 'mega_ma_deal',
      cat: '企业并购',
      severity: 3,
      sentiment: 1,
      rumorable: true,
      halfLife: 25,
      volBoost: 0.14,
      impacts: { SPR: 0.0045, DJW: 0.0045, NQX: 0.0055, finance: 0.012 },
      headline: '跨国巨头达成{billion}亿美元世纪并购案，激发行业整合热潮',
      body: '溢价收购提振市场对企业资产重估与投行并购回暖的乐观预期。'
    },
    {
      id: 'ma_blocked',
      cat: '企业并购',
      severity: 2,
      sentiment: -1,
      rumorable: false,
      halfLife: 18,
      volBoost: 0.06,
      impacts: { NQX: -0.003, SPR: -0.002 },
      headline: '{regulator}以反竞争为由否决大型跨行业并购交易',
      body: '套利资金撤出相关板块，并购风险溢价小幅走阔。'
    },

    // === 12. 个股专属模板 (6 templates, dynamically bound to a stock) ===
    {
      id: 'stock_earnings_beat',
      cat: '个股财报',
      stockSpecific: true,
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 35,
      volBoost: 0.12,
      stockShock: 0.055,
      headline: '{stockName}({stockSym})季报营收与净利大超预期{pctMed}%，上调全年指引',
      body: '公司核心业务毛利率创历史新高并宣布扩大股票回购计划，盘中买盘蜂拥而至。'
    },
    {
      id: 'stock_earnings_miss',
      cat: '个股财报',
      stockSpecific: true,
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 35,
      volBoost: 0.14,
      stockShock: -0.065,
      headline: '{stockName}({stockSym})业绩暴雷大幅不及预期，下调下季订单展望',
      body: '行业需求放缓与库存减值拖累净利润大幅下滑，多家投行紧急下调目标价。'
    },
    {
      id: 'stock_ceo_scandal',
      cat: '公司治理',
      stockSpecific: true,
      severity: 3,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 40,
      volBoost: 0.16,
      stockShock: -0.075,
      headline: '{stockName}({stockSym})突发高管内幕交易丑闻，CEO宣布引咎辞职',
      body: '监管部门已介入立案调查，治理风险引发机构投资者紧急减仓。'
    },
    {
      id: 'stock_buyout_offer',
      cat: '企业并购',
      stockSpecific: true,
      severity: 3,
      sentiment: 1,
      rumorable: true,
      halfLife: 35,
      volBoost: 0.14,
      stockShock: 0.080,
      headline: '传产业资本拟以溢价{pctMed}%收购{stockName}({stockSym})控股权',
      body: '潜在要约收购消息点燃二级市场估值重估行情，该股成交量急剧放大。'
    },
    {
      id: 'stock_major_order',
      cat: '个股动态',
      stockSpecific: true,
      severity: 2,
      sentiment: 1,
      rumorable: false,
      halfLife: 25,
      volBoost: 0.06,
      stockShock: 0.036,
      headline: '{stockName}({stockSym})斩获长期战略大单，锁定未来三年核心产能',
      body: '重磅合同显著增强业绩确定性，股价应声拉升。'
    },
    {
      id: 'stock_product_recall',
      cat: '个股动态',
      stockSpecific: true,
      severity: 2,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 25,
      volBoost: 0.07,
      stockShock: -0.042,
      headline: '{stockName}({stockSym})因核心部件缺陷宣布大规模产品召回',
      body: '一次性召回成本与品牌声誉受损令股价短线承压。'
    },

    // === 13. 外汇专属模板 (7 templates, board: 'fx', volBoost <= 0.08) ===
    {
      id: 'fx_boj_intervention',
      cat: '外汇',
      board: 'fx',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 24,
      volBoost: 0.05,
      impacts: { 'FDU/TKY': -0.011 },
      headline: '东瀛财务省疑似入场卖出联邦元干预汇率，联邦元/东瀛円急挫',
      body: '东瀛外汇官员警告不排除一切必要措施平抑单边贬值，东瀛円买盘瞬间涌入。'
    },
    {
      id: 'fx_ecb_hike',
      cat: '外汇',
      board: 'fx',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 26,
      volBoost: 0.05,
      impacts: { 'ERO/FDU': 0.0055, FX_USD: -0.002 },
      headline: '欧罗央行意外加息{bps}个基点，欧罗/联邦元直线拉升',
      body: '欧罗区通胀压力超出预期迫使央行采取更强硬紧缩姿态，欧罗利差优势显著扩大。'
    },
    {
      id: 'fx_ecb_dovish',
      cat: '外汇',
      board: 'fx',
      severity: 2,
      sentiment: -1,
      rumorable: false,
      halfLife: 20,
      volBoost: 0.03,
      impacts: { 'ERO/FDU': -0.0045, FX_USD: 0.0018 },
      headline: '欧罗区制造业PMI跌破荣枯线，欧罗央行官员暗示提前宽松',
      body: '经济增长疲软压制欧罗汇率，资金回流联邦元资产。'
    },
    {
      id: 'fx_slp_political',
      cat: '外汇',
      board: 'fx',
      severity: 3,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 28,
      volBoost: 0.06,
      impacts: { 'SLP/FDU': -0.0085 },
      headline: '银镑财政预算方案引发议会僵局与债市动荡，银镑/联邦元承压跳水',
      body: '财政可持续性担忧推升国债收益率，海外资金加速削减银镑敞口。'
    },
    {
      id: 'fx_hkma_defend',
      cat: '外汇',
      board: 'fx',
      severity: 2,
      sentiment: -1,
      rumorable: false,
      halfLife: 15,
      volBoost: 0.02,
      impacts: { 'FDU/HKY': -0.0025 },
      headline: '香江金管局触发弱方兑换保证并回笼流动性，联邦元/香江元自高位回落',
      body: '联系汇率机制稳固运行，银行间拆息走高有效收敛汇率偏离。'
    },
    {
      id: 'fx_us_deficit',
      cat: '外汇',
      board: 'fx',
      severity: 2,
      sentiment: -1,
      rumorable: false,
      halfLife: 22,
      volBoost: 0.03,
      impacts: { FX_USD: -0.0038 },
      headline: '联邦财政赤字与发债规模预期上调，联邦元指数温和走软',
      body: '主权债供给压力引发外汇市场重新评估联邦元估值，主要非美货币普遍反弹。'
    },
    {
      id: 'fx_carry_unwind',
      cat: '外汇',
      board: 'fx',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 32,
      volBoost: 0.07,
      impacts: { 'FDU/TKY': -0.026, FX_USD: -0.0035 },
      headline: '突发：全球套息交易触发程序化止损平仓，东瀛円暴力飙升',
      body: '杠杆资金集中回补低息融资货币，联邦元/东瀛円盘中出现急跌闪崩走势。'
    },

    // === 14. 加密货币专属模板 (12 templates, board: 'crypto', symmetric bull/bear drift, volBoost <= 0.08) ===
    {
      id: 'crypto_etf_approved',
      cat: '加密货币',
      board: 'crypto',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      halfLife: 45,
      volBoost: 0.07,
      impacts: { CRYPTO: 0.085, BTX: 0.025 },
      headline: '突发：{regulator}正式批准现货加密资产ETF上市交易，机构增量资金涌入',
      body: '传统资管巨头获准通过合规渠道配置加密资产，比特星与加密综合指数直线暴拉。'
    },
    {
      id: 'crypto_halving_rally',
      cat: '加密货币',
      board: 'crypto',
      severity: 4,
      sentiment: 1,
      rumorable: false,
      halfLife: 45,
      volBoost: 0.06,
      impacts: { CRYPTO: 0.095 },
      headline: '突发：主流加密网络迎来区块奖励减半与主权基金增持，加密全线飙升',
      body: '新增供给减半叠加长线资金持续净流入，场外买盘推动加密板块强势突破。'
    },
    {
      id: 'crypto_exchange_hack',
      cat: '加密货币',
      board: 'crypto',
      severity: 5,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 55,
      volBoost: 0.08,
      impacts: { CRYPTO: -0.150 },
      headline: '黑天鹅：大型离岸加密交易所突发巨额资产被盗并暂停提币，加密全线崩盘',
      body: '链上追踪显示冷钱包异常流出数十亿资产，挤兑恐慌迅速席卷整个数字资产市场。'
    },
    {
      id: 'crypto_stablecoin_depeg',
      cat: '加密货币',
      board: 'crypto',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 40,
      volBoost: 0.07,
      impacts: { CRYPTO: -0.090 },
      headline: '突发：头部美元稳定币储备审计遭质疑并脱锚跌破0.95，加密市场流动性骤紧',
      body: '链上借贷协议清算线大面积触发，衍生品资金费率瞬间转负。'
    },
    {
      id: 'crypto_mining_ban',
      cat: '加密货币',
      board: 'crypto',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      halfLife: 30,
      volBoost: 0.05,
      impacts: { CRYPTO: -0.032 },
      headline: '{country}宣布收紧加密资产挖矿与场外结算监管，算力面临迁移',
      body: '监管趋严令部分矿企减持库存筹资搬迁，主流币种短线承压下挫。'
    },
    {
      id: 'crypto_whale_liq',
      cat: '加密货币',
      board: 'crypto',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 24,
      volBoost: 0.05,
      impacts: { CRYPTO: -0.028 },
      headline: '链上监测显示巨鲸高杠杆多单连环爆仓，引发加密合约瀑布式下探',
      body: '全网一小时内强平规模突破十亿美元，高弹性山寨币跌幅尤为剧烈。'
    },
    {
      id: 'crypto_inst_inflow',
      cat: '加密货币',
      board: 'crypto',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 28,
      volBoost: 0.05,
      impacts: { CRYPTO: 0.034 },
      headline: '数字资产基金单周净流入创季度新高，机构配置需求回暖',
      body: '合规托管渠道买盘持续增强，加密综合指数及主流币种集体走强。'
    },
    {
      id: 'crypto_etr_upgrade',
      cat: '加密货币',
      board: 'crypto',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 28,
      volBoost: 0.04,
      impacts: { ETR: 0.022, CRYPTO: 0.022 },
      headline: '以太链主网分片扩容升级顺利激活，链上Gas费下降逾六成',
      body: '开发者生态活跃度创下新高，以太链领涨主流公链资产。'
    },
    {
      id: 'crypto_dogx_hype',
      cat: '加密货币',
      board: 'crypto',
      severity: 4,
      sentiment: 1,
      rumorable: false,
      overshoot: true,
      halfLife: 22,
      volBoost: 0.05,
      impacts: { DOGX: 0.220 },
      headline: '科技圈知名人物社交平台发布狗狗星表情包，DOGX短线暴力拉升',
      body: '散户FOMO情绪瞬间点燃Meme币板块，狗狗星成交量飙升至平日十倍以上。'
    },
    {
      id: 'coin_major_listing',
      cat: '加密动态',
      board: 'crypto',
      coinSpecific: true,
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 26,
      volBoost: 0.04,
      coinShock: 0.045,
      headline: '顶级合规数字交易所宣布上线{coinName}({coinSym})现货与永续合约',
      body: '流动性预期大幅改善吸引买盘迅速涌入，该币种盘中强势拉升。'
    },
    {
      id: 'coin_unlock_selloff',
      cat: '加密动态',
      board: 'crypto',
      coinSpecific: true,
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 26,
      volBoost: 0.04,
      coinShock: -0.045,
      headline: '{coinName}({coinSym})迎来早期机构大额代币解锁，二级市场抛压骤增',
      body: '链上监测显示多笔解禁筹码转入交易所热钱包，该币种短线承压回落。'
    },
    {
      id: 'coin_rug_rumor',
      cat: '加密风险',
      board: 'crypto',
      coinSpecific: true,
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 35,
      volBoost: 0.06,
      coinShock: -0.180,
      headline: '链上预警：{coinName}({coinSym})基金会多签地址疑似大额抛售跑路',
      body: '恐慌性抛盘在薄弱深度下迅速击穿买盘支撑，市场紧急核查项目方钱包动向。'
    },

    // === 11. 全球新增区域市场（韩国 / 英国 / 德法欧洲 / 沪申 / 扩展外汇）与泡沫/股灾/救市暴涨 ===
    {
      id: 'kr_chip_boom',
      cat: '汉城市场',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 28,
      volBoost: 0.16,
      impacts: { KSX: 0.018, NQX: 0.006, TKX: 0.005, tech_semi: 0.024, 'FDU/HNW': -0.007 },
      headline: '汉城半导体与高带宽存储出口同比大增{pctBig}%，芯片权重股全线爆发',
      body: '外资大幅净买入高丽科技龙头，汉城综合指数领涨亚太市场，汉城圜同步走强。'
    },
    {
      id: 'kr_geo_shock',
      cat: '半岛局势',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 45,
      volBoost: 0.42,
      impacts: { KSX: -0.042, TKX: -0.015, HSX: -0.012, SHX: -0.009, 'FDU/HNW': 0.018, 'FDU/SWF': -0.007, 'FDU/TKY': -0.008 },
      headline: '突发：朝鲜半岛海域摩擦骤然升级，汉城股市遭遇外资恐慌性抛售',
      body: '地缘风险触发程序化止损与杠杆平仓，汉城综合指数重挫逼近熔断阈值，汉城圜急贬。'
    },
    {
      id: 'kr_shortsell_squeeze',
      cat: '汉城市场',
      severity: 4,
      sentiment: 1,
      rumorable: false,
      overshoot: true,
      halfLife: 35,
      volBoost: 0.35,
      impacts: { KSX: 0.052, tech_semi: 0.032, 'FDU/HNW': -0.009 },
      headline: '汉城金融监管部门宣布临时全面禁止卖空，高丽股市上演暴力逼空行情',
      body: '空头被迫集中回补推升指数急速拉升，汉城综合指数盘中暴涨并逼近向上熔断线。'
    },
    {
      id: 'uk_boe_surprise_cut',
      cat: '英伦央行',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 26,
      volBoost: 0.14,
      impacts: { FTS: 0.014, DXG: 0.006, PRX: 0.006, 'SLP/FDU': -0.009 },
      headline: '英伦银行意外提前降息{bps}个基点，伦城蓝筹与跨国出口股走强',
      body: '宽松信号压低银镑汇率，海外营收占比较高的伦城富时100权重股普遍获益上涨。'
    },
    {
      id: 'uk_gilt_crisis',
      cat: '英伦市场',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 42,
      volBoost: 0.38,
      impacts: { FTS: -0.028, DXG: -0.014, PRX: -0.014, SPR: -0.008, 'SLP/FDU': -0.022, 'FDU/SWF': -0.008 },
      headline: '突发：伦城激进减税预算引爆国债抛售潮，养老金面临追加保证金压力',
      body: '长端英债收益率飙升引发流动性警报，银镑闪崩、伦城富时100与欧股联动下挫。'
    },
    {
      id: 'eu_ecb_dovish',
      cat: '欧洲央行',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 28,
      volBoost: 0.15,
      impacts: { DXG: 0.015, PRX: 0.014, FTS: 0.008, 'ERO/FDU': -0.007, 'ERO/TKY': -0.006 },
      headline: '欧洲央行释放加速降息与定向再融资信号，德法股市联袂大涨',
      body: '制造业融资成本预期下降提振莱茵工业与欧陆消费板块，德意志40与巴黎40领涨欧洲。'
    },
    {
      id: 'eu_energy_crunch',
      cat: '欧洲宏观',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 48,
      volBoost: 0.40,
      impacts: { DXG: -0.032, PRX: -0.026, FTS: -0.012, energy: 0.028, 'ERO/FDU': -0.014, 'FDU/SWF': -0.010, 'ERO/TKY': -0.016 },
      headline: '突发：欧陆天然气主干管道意外中断，欧洲工业电力成本飙升',
      body: '市场担忧莱茵重工业面临停产减产风险，德意志40与巴黎40大幅跳水，瑞朗避险飙升。'
    },
    {
      id: 'cn_mega_stimulus',
      cat: '亚太政策',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      overshoot: true,
      halfLife: 45,
      volBoost: 0.45,
      regimeBias: { BULL: 0.0018, BUBBLE: 0.0010 },
      impacts: { SHX: 0.058, HSX: 0.048, KSX: 0.018, TKX: 0.012, FTS: 0.010, 'FDU/RMN': -0.011, 'AOD/FDU': 0.014, energy: 0.016 },
      headline: '重磅：内陆出台超预期降准降息与万亿财政刺激组合拳，亚太资产沸腾',
      body: '流动性预期全面逆转引发踏空资金蜂拥入场，沪申300与香江恒升暴力拉升，澳联元与离岸人明币同步走强。'
    },
    {
      id: 'cn_property_stress',
      cat: '亚太宏观',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 46,
      volBoost: 0.36,
      impacts: { SHX: -0.036, HSX: -0.034, KSX: -0.014, FTS: -0.010, 'FDU/RMN': 0.010, 'AOD/FDU': -0.015 },
      headline: '内陆头部地产商债务重组方案受挫，信用风险担忧波及亚太与商品市场',
      body: '沪申300与香江恒升承压下挫，铁矿石需求预期转弱拖累澳联元与矿业蓝筹。'
    },
    {
      id: 'fx_snb_intervention',
      cat: '外汇动态',
      board: 'fx',
      severity: 4,
      sentiment: 0,
      rumorable: false,
      overshoot: true,
      halfLife: 32,
      volBoost: 0.14,
      impacts: { 'FDU/SWF': 0.018, 'ERO/FDU': 0.005 },
      headline: '瑞朗央行意外入市抛售瑞朗并下调政策利率，打击过度升值投机盘',
      body: '联邦元/瑞朗盘中直线拉升逾1.5%，欧系货币波动率短线放大。'
    },
    {
      id: 'fx_aud_commodity_surge',
      cat: '外汇动态',
      board: 'fx',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 26,
      volBoost: 0.08,
      impacts: { 'AOD/FDU': 0.012, 'FDU/MPD': -0.006 },
      headline: '全球工业金属与铁矿石期货全线走高，商品货币澳联元强势突破',
      body: '亚太补库需求超预期支撑资源出口国汇率，澳联元/联邦元与枫叶元同步走强。'
    },
    {
      id: 'fx_cad_oil_shock',
      cat: '外汇动态',
      board: 'fx',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 26,
      volBoost: 0.08,
      impacts: { 'FDU/MPD': -0.011, 'AOD/FDU': 0.004 },
      headline: '国际原油供应意外收紧大涨逾5%，北美能源货币枫叶元强劲升值',
      body: '贸易条件改善推动买盘涌入枫叶元，联邦元/枫叶元跌穿关键均线支撑。'
    },
    {
      id: 'fx_eurjpy_carry_unwind',
      cat: '外汇突发',
      board: 'fx',
      severity: 4,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 36,
      volBoost: 0.18,
      impacts: { 'ERO/TKY': -0.026, 'FDU/TKY': -0.018, 'FDU/SWF': -0.010, 'FDU/HNW': 0.010 },
      headline: '突发：全球高息套息交易遭遇连锁平仓，欧罗/东瀛円盘中闪崩',
      body: '风险资产剧烈震荡迫使宏观对冲基金紧急回补东瀛円与瑞朗融资空头，避险货币全线暴涨。'
    },
    {
      id: 'global_bubble_mania',
      cat: '市场狂热',
      severity: 4,
      sentiment: 1,
      rumorable: false,
      halfLife: 55,
      volBoost: 0.35,
      regimeBias: { BULL: 0.0030, BUBBLE: 0.0080 },
      impacts: { NQX: 0.034, SPR: 0.020, DJW: 0.016, KSX: 0.030, SHX: 0.032, HSX: 0.026, DXG: 0.020, PRX: 0.018, TKX: 0.022, FTS: 0.012, VNX: 0.038, CRYPTO: 0.060, 'AOD/FDU': 0.010 },
      headline: '【非理性繁荣】全球散户开户与融资余额创历史峰值，科技与成长股掀逼空狂潮',
      body: '颠覆性技术叙事叠加热钱涌入令多国股指加速脱离基本面，市场估值进入高波动泡沫敏感区。'
    },
    {
      id: 'global_liquidity_crash',
      cat: '系统性股灾',
      severity: 5,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 80,
      volBoost: 1.15,
      regimeBias: { CRISIS: 0.0080, CRASH: 0.0180 },
      impacts: { NQX: -0.064, SPR: -0.056, DJW: -0.052, FTS: -0.046, DXG: -0.056, PRX: -0.054, TKX: -0.060, KSX: -0.066, HSX: -0.064, SHX: -0.058, VNX: -0.068, finance: -0.075, FX_USD: 0.014, 'FDU/TKY': -0.024, 'FDU/SWF': -0.018, 'FDU/HNW': 0.024, 'AOD/FDU': -0.022, 'ERO/TKY': -0.028, CRYPTO: -0.100 },
      headline: '黑天鹅：全球大型金融清算机构爆发流动性挤兑，多国股市面临熔断冲击',
      body: '跨市场杠杆连环平仓引发无差别抛售，欧美亚主要股指集体暴跌，避险资金疯狂涌入联邦元、东瀛円与瑞朗。'
    },
    {
      id: 'global_cb_rescue_meltup',
      cat: '联合救市',
      severity: 5,
      sentiment: 1,
      rumorable: false,
      overshoot: true,
      halfLife: 65,
      volBoost: 0.90,
      regimeBias: { BULL: 0.0035, SIDEWAYS: 0.0040, CRISIS: -0.0040, CRASH: -0.0080 },
      impacts: { NQX: 0.068, SPR: 0.058, DJW: 0.054, FTS: 0.046, DXG: 0.056, PRX: 0.054, TKX: 0.062, KSX: 0.066, HSX: 0.064, SHX: 0.060, VNX: 0.070, FX_USD: -0.012, 'AOD/FDU': 0.018, 'FDU/HNW': -0.018, 'ERO/TKY': 0.020, CRYPTO: 0.095 },
      headline: '史诗级救市：全球六大央行紧急宣布联合降息与无限流动性互换，全球股市暴力逼空',
      body: '空头仓位遭遇历史性轧空踩踏，欧美亚各大股指盘中垂直拉升，多个市场触及或逼近向上暴涨熔断线。'
    },

    // === 12. 个股极端催化剂（单日飙升 / 急挫 — 无涨跌幅市场可暴力波动，有涨跌停市场直封涨跌停）===
    {
      id: 'stock_ext_buyout',
      cat: '个股并购',
      stockSpecific: true,
      stockExtreme: true,
      severity: 4,
      sentiment: 1,
      rumorable: false,
      halfLife: 30,
      volBoost: 0.08,
      stockShock: 0.40,
      headline: '重磅并购：{stockName}({stockSym})获行业巨头高溢价现金收购要约，股价直线飙升',
      body: '收购方提出较前收盘溢价近五成的私有化方案，买盘瞬间扫空卖单，无涨跌幅限制市场大幅跳空暴涨。'
    },
    {
      id: 'stock_ext_breakthrough',
      cat: '个股突破',
      stockSpecific: true,
      stockExtreme: true,
      severity: 4,
      sentiment: 1,
      rumorable: false,
      halfLife: 35,
      volBoost: 0.08,
      stockShock: 0.45,
      headline: '突发利好：{stockName}({stockSym})核心产品获颠覆性突破并斩获百亿级超级大单',
      body: '多家顶级投行紧急上调目标价逾一倍，资金蜂拥抢筹推动该股单日罕见暴涨。'
    },
    {
      id: 'stock_ext_squeeze',
      cat: '个股逼空',
      stockSpecific: true,
      stockExtreme: true,
      severity: 4,
      sentiment: 1,
      rumorable: false,
      overshoot: true,
      halfLife: 28,
      volBoost: 0.10,
      stockShock: 0.52,
      headline: '史诗级逼空：{stockName}({stockSym})空头仓位过高引发散户与量化合力轧空暴涨',
      body: '高额融券空头被迫不计成本平仓止损，成交量放大十倍以上，该股盘中垂直拉升。'
    },
    {
      id: 'stock_ext_blowout',
      cat: '个股业绩',
      stockSpecific: true,
      stockExtreme: true,
      severity: 4,
      sentiment: 1,
      rumorable: false,
      halfLife: 32,
      volBoost: 0.06,
      stockShock: 0.30,
      headline: '业绩狂飙：{stockName}({stockSym})季报营收与净利润双双翻倍，大幅上调全年指引',
      body: '核心业务毛利率远超市场最乐观预期，机构资金大举扫货推升估值重估。'
    },
    {
      id: 'stock_ext_fraud_report',
      cat: '做空狙击',
      stockSpecific: true,
      stockExtreme: true,
      severity: 4,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 40,
      volBoost: 0.10,
      stockShock: -0.46,
      headline: '突发做空：知名做空机构发布长篇报告指控{stockName}({stockSym})涉嫌系统性财务造假',
      body: '报告直指公司虚增海外营收与关联交易，市场信任瞬间崩塌引发恐慌性踩踏急挫。'
    },
    {
      id: 'stock_ext_product_fail',
      cat: '重大利空',
      stockSpecific: true,
      stockExtreme: true,
      severity: 4,
      sentiment: -1,
      rumorable: false,
      halfLife: 38,
      volBoost: 0.09,
      stockShock: -0.44,
      headline: '重大黑天鹅：{stockName}({stockSym})拳头产品曝严重缺陷遭监管禁售/核心试验宣告失败',
      body: '未来三年业绩增长逻辑遭遇毁灭性打击，卖盘涌出导致该股单日断崖式暴跌。'
    },
    {
      id: 'stock_ext_earnings_bomb',
      cat: '业绩爆雷',
      stockSpecific: true,
      stockExtreme: true,
      severity: 4,
      sentiment: -1,
      rumorable: false,
      halfLife: 34,
      volBoost: 0.07,
      stockShock: -0.34,
      headline: '业绩爆雷：{stockName}({stockSym})突发巨额商誉减值并由盈转亏，下调全年盈利指引',
      body: '主营业务订单断崖下滑远逊预期，多家机构紧急下调评级引发集中抛售。'
    },
    {
      id: 'stock_ext_default_probe',
      cat: '信用危机',
      stockSpecific: true,
      stockExtreme: true,
      severity: 4,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 42,
      volBoost: 0.10,
      stockShock: -0.52,
      headline: '突发警报：{stockName}({stockSym})实控人涉嫌违规被立案调查且美元债触发交叉违约',
      body: '银行紧急收紧授信额度引发流动性危机担忧，该股遭遇无差别恐慌抛售重挫。'
    },

    // === 15. 幻界综合指数 (VNX / VIRTUAL) 与虚构板块专属催化剂 ===
    {
      id: 'vnx_orbital_breakthrough',
      cat: '幻界前沿',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      halfLife: 42,
      volBoost: 0.36,
      impacts: { VNX: 0.036, virtual_space: 0.062, virtual_energy: 0.028 },
      headline: '重磅突破：同步轨道天梯主缆载荷测试超预期，星际基建概念引爆幻界市场',
      body: '近地轨道运输单位成本有望下降七成，幻界综合指数(VNX)与航天能源板块强势飙升。'
    },
    {
      id: 'vnx_fusion_commercial',
      cat: '幻界能源',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 32,
      volBoost: 0.18,
      impacts: { VNX: 0.018, virtual_energy: 0.048, energy: 0.010 },
      headline: '商业紧凑型核聚变堆实现连续千小时净能量输出，幻界能源股全线大涨',
      body: '高密度清洁能源商业化提前落地，大幅打开算力中心与星际制造的长期成长天花板。'
    },
    {
      id: 'vnx_quantum_chip_era',
      cat: '幻界科技',
      severity: 4,
      sentiment: 1,
      rumorable: true,
      halfLife: 40,
      volBoost: 0.34,
      impacts: { VNX: 0.030, virtual_quantum: 0.058, tech_semi: 0.018, NQX: 0.008 },
      headline: '突发利好：常温容错万比特量子晶圆实现量产良率突破，量子算力板块沸腾',
      body: '多国科研机构与云巨头竞相签署采购长单，幻界综合指数与量子安全概念领涨全场。'
    },
    {
      id: 'vnx_bio_ethics_clampdown',
      cat: '幻界监管',
      severity: 4,
      sentiment: -1,
      rumorable: true,
      overshoot: true,
      halfLife: 42,
      volBoost: 0.38,
      impacts: { VNX: -0.032, virtual_bio: -0.060, virtual_media: -0.022 },
      headline: '突发：跨国前沿科技理事会宣布暂停高侵入脑机接口与合成生物商业审批',
      body: '伦理审查与安全规范骤然趋严，幻界生物算力与前沿医疗板块遭遇集中抛售。'
    },
    {
      id: 'vnx_orbital_incident',
      cat: '幻界突发',
      severity: 4,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 45,
      volBoost: 0.44,
      impacts: { VNX: -0.038, virtual_space: -0.065, virtual_energy: -0.025, defense: 0.012 },
      headline: '黑天鹅预警：低轨星际通信中继阵列遭太阳风暴损毁，多艘货运舱被迫延迟发射',
      body: '保险赔付与在轨维修成本飙升，幻界航天与星际地产板块盘中急挫。'
    },
    {
      id: 'vnx_holo_consumer_boom',
      cat: '幻界消费',
      severity: 2,
      sentiment: 1,
      rumorable: false,
      halfLife: 22,
      volBoost: 0.10,
      impacts: { VNX: 0.012, virtual_media: 0.035, virtual_quantum: 0.014 },
      headline: '新一代无穿戴全息娱乐终端全球预售破千万台，幻界传媒板块走强',
      body: '沉浸式内容生态带动硬件与算力双轮共振，幻界综合指数温和走高。'
    },
    {
      id: 'vnx_leverage_cooling',
      cat: '幻界监管',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 28,
      volBoost: 0.22,
      impacts: { VNX: -0.022, virtual_index: -0.025, virtual_space: -0.028, virtual_quantum: -0.026 },
      headline: '幻界交易所宣布上调高波动成长股融资保证金比例，市场高位震荡回调',
      body: '杠杆资金阶段性降仓令高弹性前沿概念股普遍回吐近期涨幅。'
    },
    {
      id: 'fx_virtual_atl_turmoil',
      cat: '虚构外汇',
      board: 'fx',
      severity: 3,
      sentiment: -1,
      rumorable: false,
      overshoot: true,
      halfLife: 26,
      volBoost: 0.08,
      impacts: { 'FDU/ATL': 0.015, 'FDU/AUR': 0.014, 'SLR/TKY': -0.016, fx_virtual: 0.008 },
      headline: '亚特兰群岛与极光航道海运关税突变，高息虚构货币承压走弱',
      body: '套息资金回撤令亚特兰盾与极光币短线急贬，星环元/东瀛円同步回落。'
    },
    {
      id: 'fx_virtual_nvs_haven',
      cat: '虚构外汇',
      board: 'fx',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 24,
      volBoost: 0.07,
      impacts: { 'NVS/FDU': 0.012, 'FDU/CLD': -0.008, fx_virtual: -0.005 },
      headline: '新星经济体公布创纪录科技贸易顺差，新星克朗与云海弗罗林联袂走强',
      body: '主权财富基金增配避险科技货币，新星克朗/联邦元突破月度阻力位。'
    },
    {
      id: 'crypto_virtual_qntx_upgrade',
      cat: '虚构加密',
      board: 'crypto',
      severity: 3,
      sentiment: 1,
      rumorable: false,
      halfLife: 28,
      volBoost: 0.06,
      impacts: { QNTX: 0.055, VOID: 0.045, ASTR: 0.048, DRKM: 0.040, CRYPTO: 0.018 },
      headline: '量子熵币(QNTX)与虚空协议(VOID)完成抗量子零知识跨链主网升级',
      body: '链上锁仓量单日激增四成，虚构公链生态代币全线大涨。'
    },
    {
      id: 'crypto_virtual_neko_frenzy',
      cat: '虚构加密',
      board: 'crypto',
      severity: 4,
      sentiment: 1,
      rumorable: false,
      overshoot: true,
      halfLife: 22,
      volBoost: 0.07,
      impacts: { NEKO: 0.240, CRYPTO: 0.015 },
      headline: '招财猫币(NEKO)登顶社交热搜榜首，社区买盘涌入引发盘中暴力拉升',
      body: '高弹性虚构 Meme 币成交额井喷，多空剧烈博弈导致日内振幅急剧放大。'
    }
  ];

  // Scheduled macro calendar definitions
  const CALENDAR_DEFS = [
    {
      key: 'fed_rate',
      title: '联邦储备委员会利率决议',
      intervalDays: 30,
      offsetDays: 14,
      tickOfDay: 840, // 14:00
      importance: 5,
      outcomes: [
        {
          label: '超预期（鸽派利好）',
          severity: 4,
          sentiment: 1,
          impacts: { NQX: 0.022, SPR: 0.016, DJW: 0.013, TKX: 0.010, HSX: 0.014, FX_USD: -0.008, 'FDU/TKY': -0.005, CRYPTO: 0.045 },
          headline: '【议息决议】联邦储备委员会立场偏鸽超预期，市场大涨',
          body: '利率决议与政策声明较市场定价更为宽松，科技与风险资产全线走高。'
        },
        {
          label: '符合预期',
          severity: 2,
          sentiment: 0,
          impacts: { NQX: 0.003, SPR: 0.002, DJW: 0.002 },
          headline: '【议息决议】联邦储备委员会按兵不动，声明完全符合市场预期',
          body: '政策路径平稳未引发剧烈重新定价，市场温和消化决议内容。'
        },
        {
          label: '低于预期（鹰派利空）',
          severity: 4,
          sentiment: -1,
          impacts: { NQX: -0.024, SPR: -0.017, DJW: -0.014, TKX: -0.010, HSX: -0.016, FX_USD: 0.008, 'FDU/TKY': 0.005, CRYPTO: -0.045 },
          headline: '【议息决议】联邦储备委员会释放鹰派信号超预期，股市跳水',
          body: '利率指引高于期货隐含路径，成长股与高估值资产遭遇抛压。'
        }
      ]
    },
    {
      key: 'jobs_report',
      title: '联邦月度非农就业报告',
      intervalDays: 21,
      offsetDays: 4,
      tickOfDay: 600, // 10:00
      importance: 4,
      outcomes: [
        {
          label: '超预期',
          severity: 3,
          sentiment: 1,
          impacts: { DJW: 0.012, SPR: 0.010, NQX: 0.008, TKX: 0.006, FX_USD: 0.004, 'FDU/TKY': 0.004 },
          headline: '【就业数据】月度新增就业强劲超预期，经济软着陆前景稳固',
          body: '就业增长稳健且薪资通胀可控，美股蓝筹与大盘同步上扬。'
        },
        {
          label: '符合预期',
          severity: 1,
          sentiment: 0,
          impacts: { SPR: 0.002, DJW: 0.002 },
          headline: '【就业数据】月度非农就业与失业率双双符合市场预期',
          body: '劳动力市场延续温和平衡态势，大盘维持窄幅震荡。'
        },
        {
          label: '低于预期',
          severity: 3,
          sentiment: -1,
          impacts: { DJW: -0.014, SPR: -0.013, NQX: -0.011, HSX: -0.008, FX_USD: -0.005, 'FDU/TKY': -0.006 },
          headline: '【就业数据】新增就业大幅低于预期、失业率抬头，市场担忧增长失速',
          body: '数据疲软引发衰退担忧，周期板块领跌。'
        }
      ]
    },
    {
      key: 'cpi_report',
      title: '联邦月度CPI通胀数据',
      intervalDays: 21,
      offsetDays: 11,
      tickOfDay: 600, // 10:00
      importance: 4,
      outcomes: [
        {
          label: '低于预期（通胀降温）',
          severity: 3,
          sentiment: 1,
          impacts: { NQX: 0.018, SPR: 0.012, DJW: 0.009, HSX: 0.010, FX_USD: -0.006, CRYPTO: 0.032 },
          headline: '【通胀数据】月度CPI低于市场预期，降息窗口进一步打开',
          body: '核心通胀压力显著缓解，成长与科技股强势领涨。'
        },
        {
          label: '符合预期',
          severity: 1,
          sentiment: 0,
          impacts: { SPR: 0.001, NQX: 0.002 },
          headline: '【通胀数据】月度CPI与核心通胀均符合市场一致预期',
          body: '数据未偏离基准路径，股债波动趋于收敛。'
        },
        {
          label: '超预期（通胀反弹）',
          severity: 4,
          sentiment: -1,
          impacts: { NQX: -0.020, SPR: -0.014, DJW: -0.011, TKX: -0.008, HSX: -0.011, FX_USD: 0.007, CRYPTO: -0.035 },
          headline: '【通胀数据】月度核心CPI超预期反弹，利率预期再度抬升',
          body: '通胀二次抬头担忧压制风险偏好，科技与长久期资产承压。'
        }
      ]
    },
    {
      key: 'boj_meeting',
      title: '东瀛央行货币政策会议',
      intervalDays: 35,
      offsetDays: 20,
      tickOfDay: 630, // 10:30
      importance: 4,
      outcomes: [
        {
          label: '超预期宽松',
          severity: 3,
          sentiment: 1,
          impacts: { TKX: 0.020, HSX: 0.006, SPR: 0.004, 'FDU/TKY': 0.014 },
          headline: '【东瀛央行】决议偏向宽松超预期，东瀛225大幅走强',
          body: '央行淡化近期紧缩预期，日元走弱助推东瀛出口龙头上攻。'
        },
        {
          label: '符合预期',
          severity: 1,
          sentiment: 0,
          impacts: { TKX: 0.002 },
          headline: '【东瀛央行】维持现行政策框架不变，决议符合市场预期',
          body: '亚太市场表现平稳，日元维持区间波动。'
        },
        {
          label: '意外鹰派',
          severity: 4,
          sentiment: -1,
          impacts: { TKX: -0.028, NQX: -0.008, HSX: -0.010, 'FDU/TKY': -0.020 },
          headline: '【东瀛央行】货币政策意外转鹰，日元飙升拖累东瀛225跳水',
          body: '套息资金回撤令亚太股市承压，出口板块领跌。'
        }
      ]
    },
    {
      key: 'ecb_rate',
      title: '欧罗央行利率决议',
      intervalDays: 30,
      offsetDays: 7,
      tickOfDay: 840, // 14:00
      importance: 4,
      board: 'fx',
      useAltRng: true,
      outcomes: [
        {
          label: '超预期鹰派',
          severity: 3,
          sentiment: 1,
          impacts: { 'ERO/FDU': 0.012, FX_USD: -0.004 },
          headline: '【欧罗央行】利率决议偏鹰超预期，欧罗/联邦元快速走强',
          body: '欧罗央行强调压制通胀仍是首要任务，利率路径上修推升欧罗汇率。'
        },
        {
          label: '符合预期',
          severity: 1,
          sentiment: 0,
          impacts: { 'ERO/FDU': 0.001 },
          headline: '【欧罗央行】利率维持不变且声明符合预期，汇市反应平淡',
          body: '欧罗/联邦元在决议公布后保持窄幅震荡。'
        },
        {
          label: '意外转鸽',
          severity: 3,
          sentiment: -1,
          impacts: { 'ERO/FDU': -0.013, FX_USD: 0.004 },
          headline: '【欧罗央行】意外释放宽松降息信号，欧罗/联邦元承压回落',
          body: '疲弱的区内增长展望促使央行转向鸽派，欧罗利差预期收窄。'
        }
      ]
    },
    {
      key: 'crypto_hearing',
      title: '加密资产监管听证会',
      intervalDays: 45,
      offsetDays: 25,
      tickOfDay: 630, // 10:30
      importance: 4,
      board: 'crypto',
      useAltRng: true,
      outcomes: [
        {
          label: '监管框架明朗（利好）',
          severity: 4,
          sentiment: 1,
          impacts: { CRYPTO: 0.075 },
          headline: '【监管听证】加密资产合规法案获跨党派支持，加密市场大涨',
          body: '明确的托管与稳定币监管框架提振机构入场信心，加密综合指数强势拉升。'
        },
        {
          label: '按部就班推进',
          severity: 1,
          sentiment: 0,
          impacts: { CRYPTO: 0.008 },
          headline: '【监管听证】听证会未公布超预期细则，加密市场维持震荡',
          body: '各方就合规路径继续征求意见，币价走势回归技术面。'
        },
        {
          label: '趋严打压（利空）',
          severity: 4,
          sentiment: -1,
          impacts: { CRYPTO: -0.095 },
          headline: '【监管听证】监管层拟对离岸交易所与高杠杆合约加码限制，加密跳水',
          body: '合规成本上升担忧引发获利盘集中出逃，主流与山寨币同步大幅下挫。'
        }
      ]
    }
  ];

  class NewsEngine {
    constructor(rng, instruments) {
      this.rng = rng;
      this.altRng = new SIM.RNG(String(rng.seed) + ':news_alt');
      this.stockExtRng = new SIM.RNG(String(rng.seed) + ':stock_ext');
      this.instruments = instruments || [];
      this.stocks = this.instruments.filter(function (ins) {
        return ins.type === 'stock';
      });
      this.coins = this.instruments.filter(function (ins) {
        return ins.type === 'crypto' && ins.symbol !== 'CRX';
      });
      this._nextId = 1;
      this.history = []; // most recent last, capped to keep memory bounded
      this.maxHistory = 600;
      this.majorHistory = []; // severity >= 4 events across full multi-year history
      this.maxMajorHistory = 600;
      this.activeDrifts = []; // { keys, vals, rawVals, decay, volBoost, volDecay, board, ... }
      this.pendingRumors = []; // { resolveTick, template, extra, rumorImpacts, targetSymbol, useAltRng }
      this.calendar = []; // generated dynamically for a rolling window
      this.regimeBias = { BULL: 0, SIDEWAYS: 0, BEAR: 0, CRISIS: 0, BUBBLE: 0, CRASH: 0 };

      // Keep original equity pools strictly unchanged
      const isEquityTpl = function (t) {
        return !t.board && !t.coinSpecific;
      };
      this._smallTemplates = NEWS_TEMPLATES.filter(function (t) {
        return isEquityTpl(t) && !t.stockSpecific && t.severity <= 3;
      });
      this._majorTemplates = NEWS_TEMPLATES.filter(function (t) {
        return isEquityTpl(t) && !t.stockSpecific && t.severity === 4;
      });
      this._swanTemplates = NEWS_TEMPLATES.filter(function (t) {
        return isEquityTpl(t) && !t.stockSpecific && t.severity === 5;
      });
      this._stockTemplates = NEWS_TEMPLATES.filter(function (t) {
        return isEquityTpl(t) && !!t.stockSpecific && !t.stockExtreme;
      });
      this._stockExtremeTemplates = NEWS_TEMPLATES.filter(function (t) {
        return !!t.stockExtreme;
      });

      // Separate FX & Crypto pools (major sev>=4 isolated from daily small news)
      this._fxTemplates = NEWS_TEMPLATES.filter(function (t) {
        return t.board === 'fx' && t.severity <= 3;
      });
      this._fxMajorTemplates = NEWS_TEMPLATES.filter(function (t) {
        return t.board === 'fx' && t.severity >= 4;
      });
      this._cryptoTemplates = NEWS_TEMPLATES.filter(function (t) {
        return t.board === 'crypto' && !t.coinSpecific && t.severity <= 3;
      });
      this._cryptoMajorTemplates = NEWS_TEMPLATES.filter(function (t) {
        return t.board === 'crypto' && t.severity >= 4;
      });
      this._coinTemplates = NEWS_TEMPLATES.filter(function (t) {
        return !!t.coinSpecific && t.severity <= 3;
      });

      this._dailyCompensator = this._computeDailyCompensator();
    }

    _computeDailyCompensator() {
      const comp = Object.create(null);
      const addPool = function (pool, ratePerDay, scaleMean) {
        if (!pool || pool.length === 0) return;
        const w = ratePerDay / pool.length;
        for (let i = 0; i < pool.length; i++) {
          const tpl = pool[i];
          const netFactor = tpl.overshoot ? 0.78 : 0.92;
          const mult = w * scaleMean * netFactor;
          if (tpl.impacts) {
            for (const k in tpl.impacts) {
              if (Object.prototype.hasOwnProperty.call(tpl.impacts, k)) {
                comp[k] = (comp[k] || 0) + tpl.impacts[k] * mult;
              }
            }
          }
        }
      };
      // Match exact stepDaily arrival rates & scale means (range(0.78,1.28) => mean 1.03; small range(0.70,1.20)*0.85 => 0.8075)
      addPool(this._swanTemplates, 1 / 180, 1.03);
      addPool(this._majorTemplates, 1 / 22 + 0.015, 1.03);
      // Small templates do not apply netFactor in stepDaily (already multiplied by 0.85)
      if (this._smallTemplates.length > 0) {
        const wSmall = (2 / this._smallTemplates.length) * 0.95 * 0.85;
        for (let i = 0; i < this._smallTemplates.length; i++) {
          const imp = this._smallTemplates[i].impacts;
          if (!imp) continue;
          for (const k in imp) {
            if (Object.prototype.hasOwnProperty.call(imp, k)) {
              comp[k] = (comp[k] || 0) + imp[k] * wSmall;
            }
          }
        }
      }
      addPool(this._fxMajorTemplates, 1 / 45, 1.03);
      addPool(this._cryptoMajorTemplates, 1 / 28, 1.03);
      // Stock-specific template mean (stepDaily draws 0.75/day across all stocks)
      if (this._stockTemplates.length > 0 && this.stocks.length > 0) {
        let sumStock = 0;
        for (let i = 0; i < this._stockTemplates.length; i++) {
          sumStock += this._stockTemplates[i].stockShock || 0;
        }
        const avgPerStock = (sumStock / this._stockTemplates.length) * (0.75 / this.stocks.length) * 0.95 * 0.85;
        for (let i = 0; i < this.stocks.length; i++) {
          const sym = this.stocks[i].symbol;
          comp[sym] = (comp[sym] || 0) + avgPerStock;
        }
      }
      // Extreme single-stock catalyst compensator (stepDaily draws 1/14 per day across all stocks)
      if (this._stockExtremeTemplates.length > 0 && this.stocks.length > 0) {
        let sumExt = 0;
        for (let i = 0; i < this._stockExtremeTemplates.length; i++) {
          const tpl = this._stockExtremeTemplates[i];
          const nf = tpl.overshoot ? 0.78 : 0.92;
          sumExt += (tpl.stockShock || 0) * nf;
        }
        const avgExt = (sumExt / this._stockExtremeTemplates.length) * (1 / (14 * this.stocks.length)) * 1.03;
        for (let i = 0; i < this.stocks.length; i++) {
          const sym = this.stocks[i].symbol;
          comp[sym] = (comp[sym] || 0) + avgExt;
        }
      }
      return comp;
    }

    getDailyCompensator() {
      return this._dailyCompensator;
    }

    static getTemplateCount() {
      return NEWS_TEMPLATES.length;
    }

    initCalendar(startDayIndex, formatDayFn) {
      this._formatDayFn = formatDayFn;
      this.calendar = [];
      this._lastCalendarGenDay = startDayIndex - 1;
      this._ensureCalendarUpTo(startDayIndex + 65);
    }

    _ensureCalendarUpTo(targetDayIndex) {
      const fromDay = Math.max(0, (this._lastCalendarGenDay || -1) + 1);
      if (targetDayIndex < fromDay) return;
      for (let d = fromDay; d <= targetDayIndex; d++) {
        for (let i = 0; i < CALENDAR_DEFS.length; i++) {
          const def = CALENDAR_DEFS[i];
          if (d >= def.offsetDays && (d - def.offsetDays) % def.intervalDays === 0) {
            const hh = Math.floor(def.tickOfDay / 60);
            const mm = def.tickOfDay % 60;
            const timeStr = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
            this.calendar.push({
              id: 'cal_' + def.key + '_' + d,
              key: def.key,
              title: def.title,
              dayIndex: d,
              dateStr: this._formatDayFn ? this._formatDayFn(d) : 'Day ' + d,
              tickOfDay: def.tickOfDay,
              timeStr: timeStr,
              importance: def.importance,
              status: 'pending',
              outcomeLabel: '待公布'
            });
          }
        }
      }
      this._lastCalendarGenDay = targetDayIndex;
      // Trim very old completed calendar events (keep last 40 past + all upcoming)
      if (this.calendar.length > 100) {
        this.calendar = this.calendar.slice(this.calendar.length - 100);
      }
    }

    syncCalendarAfterFastDays(currentDayIndex) {
      this.calendar = [];
      this._lastCalendarGenDay = currentDayIndex - 1;
      this._ensureCalendarUpTo(currentDayIndex + 65);
    }

    getChartNews(timeframe) {
      if (timeframe === '1w' || timeframe === '1M' || timeframe === '3M' || timeframe === '1Y' || timeframe === 'all') {
        return this.majorHistory;
      }
      if (timeframe === '1d') {
        if (this.majorHistory.length === 0) return this.history;
        if (this.history.length === 0) return this.majorHistory;
        const firstHistId = this.history[0].id;
        const merged = [];
        for (let i = 0; i < this.majorHistory.length; i++) {
          const m = this.majorHistory[i];
          if (m.id < firstHistId) merged.push(m);
        }
        for (let i = 0; i < this.history.length; i++) {
          merged.push(this.history[i]);
        }
        return merged;
      }
      return this.history;
    }

    getCalendar(currentDayIndex) {
      this._ensureCalendarUpTo(currentDayIndex + 60);
      return this.calendar.filter(function (ev) {
        return ev.dayIndex >= currentDayIndex - 15 && ev.dayIndex <= currentDayIndex + 60;
      });
    }

    decayDailyRegimeBias() {
      this.regimeBias.BULL *= 0.45;
      this.regimeBias.SIDEWAYS *= 0.45;
      this.regimeBias.BEAR *= 0.45;
      this.regimeBias.CRISIS *= 0.45;
      this.regimeBias.BUBBLE *= 0.45;
      this.regimeBias.CRASH *= 0.45;
    }

    emitRegimeNews(newRegimeName, prevRegimeName, clock, recordInFeed) {
      let headline = null;
      let body = null;
      let severity = 4;
      let sentiment = 0;
      let tags = ['宏观周期'];

      if (newRegimeName === 'BUBBLE') {
        headline = '【泡沫形成】全球风险偏好步入非理性繁荣，多地股指估值与杠杆率急剧攀升';
        body = '增量资金与投机情绪全面升温，高弹性指数易出现急拉逼空行情，同时尾部崩盘风险正在悄然积聚。';
        sentiment = 1;
        tags.push('泡沫', '突发');
      } else if (newRegimeName === 'CRASH') {
        severity = 5;
        sentiment = -1;
        headline =
          prevRegimeName === 'BUBBLE'
            ? '【泡沫破裂·股灾】高估值资产连锁踩踏，全球主要股指陷入系统性流动性股灾'
            : '【系统性股灾】恐慌抛售演变为跨市场流动性危机，多国指数熔断风险急剧上升';
        body = '保证金追缴与程序化止损形成负反馈螺旋，市场极易出现单日剧烈跳水熔断以及暴力反抽逼空。';
        tags.push('股灾', '突发');
      } else if (newRegimeName === 'CRISIS' && prevRegimeName !== 'CRASH') {
        headline = '【经济危机警报】宏观衰退与信用收缩信号叠加，全球市场转入高波动危机状态';
        body = '恐慌指数 FRX 明显抬升，风险资产抛压加重，避险货币走强且股指盘中熔断概率显著提高。';
        sentiment = -1;
        tags.push('危机', '突发');
      } else {
        return null;
      }

      const item = {
        id: this._nextId++,
        time: clock.totalTicks,
        dateStr: clock.dateStr,
        timeStr: clock.timeStr,
        dayIndex: clock.dayIndex,
        tickOfDay: clock.tickOfDay,
        headline: headline,
        body: body,
        severity: severity,
        sentiment: sentiment,
        tags: tags,
        impacts: { NQX: sentiment * 0.01, SPR: sentiment * 0.01, KSX: sentiment * 0.01, FTS: sentiment * 0.01, SHX: sentiment * 0.01, VNX: sentiment * 0.01 },
        isBreaking: true,
        isRumor: false,
        targetSymbol: null
      };
      this._recordNews(item, !recordInFeed);
      return item;
    }

    // Emit regional/index-specific historic secular bubble / collapse / lost-decade / break-even milestone news
    emitSecularCycleNews(indexMeta, phaseName, details, clock, recordInFeed) {
      if (!indexMeta) return null;
      const name = indexMeta.name;
      const sym = indexMeta.symbol;
      let headline = null;
      let body = null;
      let severity = 4;
      let sentiment = 0;
      const tags = ['历史周期', sym];

      if (phaseName === 'MEGA_BUBBLE') {
        headline = '【超级泡沫】' + name + '(' + sym + ')在信贷与投机狂潮推动下加速暴涨，进入历史级资产泡沫期';
        body = '增量资金持续涌入推动指数脱离基本面翻倍上行，市场狂热情绪空前高涨，长期崩盘隐患不断累积。';
        sentiment = 1;
        tags.push('超级泡沫', '突发');
      } else if (phaseName === 'BUBBLE_COLLAPSE') {
        severity = 5;
        sentiment = -1;
        headline = '【世纪泡沫破裂】' + name + '(' + sym + ')超级泡沫轰然崩塌，高杠杆出清引发深幅持续股灾';
        body = '资产价格泡沫破裂触发连锁去杠杆与信用收缩，该市场从历史峰值深度回撤并面临多年阵痛。';
        tags.push('泡沫破裂', '突发');
      } else if (phaseName === 'LOST_DECADE') {
        headline = '【长期套牢期】' + name + '(' + sym + ')步入漫长去杠杆与低迷盘整周期，历史高位恐需十年以上消化';
        body = '泡沫清算后实体资产负债表修复缓慢，指数长期运行于历史峰值下方，呈典型「失落的十年」格局。';
        sentiment = -1;
        tags.push('去杠杆');
      } else if (phaseName === 'SECULAR_RECOVERY') {
        headline = '【结构性复苏】历经漫长出清与盈利修复，' + name + '(' + sym + ')开启多年牛市剑指历史前高';
        body = '估值与企业治理重塑吸引全球长期配置资金回流，市场步入持续性重估与解套周期。';
        sentiment = 1;
        tags.push('结构复苏');
      } else if (phaseName === 'BREAK_EVEN') {
        severity = 5;
        sentiment = 1;
        const yrs = details && details.yearsUnderwater ? details.yearsUnderwater.toFixed(1) : '多';
        headline = '【世纪解套】' + name + '(' + sym + ')历经 ' + yrs + ' 年漫长套牢后，今日终于重返并突破历史泡沫峰值！';
        body = '跨越完整经济与世代周期后，该指数正式刷新多年前超级泡沫创下的历史最高纪录，载入金融史册。';
        tags.push('世纪解套', '突发');
      } else {
        return null;
      }

      const impacts = {};
      impacts[sym] = sentiment * 0.012;
      const item = {
        id: this._nextId++,
        time: clock.totalTicks,
        dateStr: clock.dateStr,
        timeStr: clock.timeStr,
        dayIndex: clock.dayIndex,
        tickOfDay: clock.tickOfDay,
        headline: headline,
        body: body,
        severity: severity,
        sentiment: sentiment,
        tags: tags,
        impacts: impacts,
        isBreaking: severity >= 4,
        isRumor: false,
        targetSymbol: sym
      };
      this._recordNews(item, !recordInFeed);
      return item;
    }

    getRegimeBias() {
      return this.regimeBias;
    }

    _applyImpactsToState(impacts, halfLife, volBoost, overshoot, boardTag) {
      const hl = halfLife || 30;
      const decay = Math.pow(0.5, 1 / hl);
      const immediate = {};
      const driftKeys = [];
      const driftVals = [];
      const rawVals = [];
      const normSum = 1 / (1 - decay);
      for (const k in impacts) {
        if (!Object.prototype.hasOwnProperty.call(impacts, k)) continue;
        const v = impacts[k];
        immediate[k] = v * 0.58;
        driftKeys.push(k);
        driftVals.push((v * 0.42) / normSum);
        rawVals.push(v);
      }
      const entry = {
        keys: driftKeys,
        vals: driftVals,
        rawVals: rawVals,
        decay: decay,
        volBoost: volBoost || 0.15,
        volDecay: Math.pow(0.5, 1 / Math.max(12, hl * 0.5)),
        board: boardTag || 'equity',
        age: 0,
        maxAge: Math.min(200, Math.round(hl * 3.5)),
        overshootAt: overshoot ? Math.max(8, Math.round(hl * 0.55)) : -1,
        overshootTriggered: false
      };
      this.activeDrifts.push(entry);
      return immediate;
    }

    _recordNews(item, majorOnly) {
      if (!majorOnly) {
        this.history.push(item);
        if (this.history.length > this.maxHistory) {
          this.history.shift();
        }
      }
      if (item.severity >= 4) {
        this.majorHistory.push(item);
        if (this.majorHistory.length > this.maxMajorHistory) {
          this.majorHistory.shift();
        }
      }
    }

    _pickListedAsset(pool, rng, clock) {
      if (!pool || pool.length === 0) return null;
      const curOff = clock && clock.dayOffset !== undefined ? clock.dayOffset : null;
      if (curOff === null || curOff >= 0) {
        return rng.pick(pool);
      }
      for (let tries = 0; tries < 8; tries++) {
        const cand = rng.pick(pool);
        if (cand && (cand.listedDayOffset === undefined || cand.listedDayOffset <= curOff)) {
          return cand;
        }
      }
      const active = [];
      for (let i = 0; i < pool.length; i++) {
        const item = pool[i];
        if (item.listedDayOffset === undefined || item.listedDayOffset <= curOff) {
          active.push(item);
        }
      }
      return active.length > 0 ? rng.pick(active) : null;
    }

    injectHistoricalEvents(events, startDayOffset, dateToDayOffsetFn) {
      if (!events || events.length === 0 || typeof dateToDayOffsetFn !== 'function') return 0;
      const matched = [];
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (!ev || !ev.date || !ev.headline) continue;
        const off = dateToDayOffsetFn(ev.date);
        if (off >= startDayOffset && off < 0) {
          matched.push({ ev: ev, off: off });
        }
      }
      matched.sort(function (a, b) {
        return a.off - b.off;
      });
      // Keep at most 120 milestones in majorHistory and last 60 in history so UI stays snappy
      const capped = matched.length > 120 ? matched.slice(matched.length - 120) : matched;
      const feedStartIdx = Math.max(0, capped.length - 60);

      for (let i = 0; i < capped.length; i++) {
        const ev = capped[i].ev;
        const off = capped[i].off;
        const dayIndex = off - startDayOffset;
        const sev = Math.max(3, Math.min(5, ev.severity || 4));
        const text = (ev.headline || '') + (ev.body || '');
        let sentiment = ev.sentiment;
        if (sentiment === undefined || sentiment === null) {
          if (/崩|跌|危机|破产|熔断|黑天鹅|股灾|衰退|抛售|冲击|暴雷|寒冬|重挫|泡沫破/.test(text)) {
            sentiment = -1;
          } else if (/突破|新高|牛市|复苏|登顶|暴涨|繁荣|狂潮|批准|上市|解套|大涨/.test(text)) {
            sentiment = 1;
          } else {
            sentiment = 0;
          }
        }
        const reg = ev.region || 'GLOBAL';
        const sgn = sentiment === 0 ? 0.01 : sentiment * 0.02;
        const impacts = {};
        if (reg === 'US') {
          impacts.SPR = sgn; impacts.NQX = sgn; impacts.DJW = sgn;
        } else if (reg === 'ASIA') {
          impacts.TKX = sgn; impacts.HSX = sgn; impacts.SHX = sgn; impacts.KSX = sgn;
        } else if (reg === 'EU') {
          impacts.FTS = sgn; impacts.DXG = sgn; impacts.PRX = sgn;
        } else if (reg === 'CRYPTO') {
          impacts.CRYPTO = sgn; impacts.CRX = sgn; impacts.BTX = sgn;
        } else if (reg === 'FX') {
          impacts.FX_USD = sgn;
        } else if (reg === 'VIRTUAL') {
          impacts.VNX = sgn;
        } else {
          impacts.SPR = sgn; impacts.NQX = sgn; impacts.DJW = sgn;
          impacts.TKX = sgn; impacts.HSX = sgn; impacts.FTS = sgn; impacts.VNX = sgn;
        }
        if (ev.symbol) impacts[ev.symbol] = sgn;

        const item = {
          id: this._nextId++,
          time: dayIndex * 1440 + 570,
          dateStr: ev.date,
          timeStr: '09:30',
          dayIndex: dayIndex,
          tickOfDay: 570,
          headline: ev.headline,
          body: ev.body || '',
          severity: sev,
          sentiment: sentiment,
          tags: ['历史里程碑', reg].concat(sev >= 4 ? ['重大'] : []),
          impacts: impacts,
          isBreaking: sev >= 4,
          isRumor: false,
          isHistorical: true,
          targetSymbol: ev.symbol || null
        };
        this.majorHistory.push(item);
        if (this.majorHistory.length > this.maxMajorHistory) {
          this.majorHistory.shift();
        }
        if (i >= feedStartIdx) {
          this.history.push(item);
          if (this.history.length > this.maxHistory) {
            this.history.shift();
          }
        }
      }
      return capped.length;
    }

    _emitDailyMajor(tpl, clock, useAltRng, recordInFeed, customRng) {
      const rng = customRng || (useAltRng ? this.altRng : this.rng);
      const extra = {};
      let targetSymbol = null;
      const impacts = {};
      const scale = rng.range(0.78, 1.28);

      if (tpl.stockSpecific && this.stocks.length > 0) {
        const stock = this._pickListedAsset(this.stocks, rng, clock);
        if (!stock) return { item: null, shock: {}, volBoost: 0 };
        extra.stockName = stock.name;
        extra.stockSym = stock.symbol;
        targetSymbol = stock.symbol;
        impacts[stock.symbol] = tpl.stockShock * scale;
      } else if (tpl.coinSpecific && this.coins.length > 0) {
        const coin = this._pickListedAsset(this.coins, rng, clock);
        if (!coin) return { item: null, shock: {}, volBoost: 0 };
        extra.coinName = coin.name;
        extra.coinSym = coin.symbol;
        targetSymbol = coin.symbol;
        impacts[coin.symbol] = tpl.coinShock * scale;
      } else {
        for (const k in tpl.impacts) {
          if (Object.prototype.hasOwnProperty.call(tpl.impacts, k)) {
            impacts[k] = tpl.impacts[k] * scale;
          }
        }
      }

      const headline = fillTemplate(tpl.headline, rng, extra);
      const body = fillTemplate(tpl.body, rng, extra);
      const item = {
        id: this._nextId++,
        time: clock.totalTicks,
        dateStr: clock.dateStr,
        timeStr: clock.timeStr,
        dayIndex: clock.dayIndex,
        tickOfDay: clock.tickOfDay,
        headline: headline,
        body: body,
        severity: tpl.severity,
        sentiment: tpl.sentiment,
        tags: [tpl.cat].concat(tpl.severity >= 4 ? ['突发'] : []).concat(targetSymbol ? [targetSymbol] : Object.keys(impacts).slice(0, 3)),
        impacts: impacts,
        isBreaking: tpl.severity >= 4,
        isRumor: false,
        targetSymbol: targetSymbol
      };
      this._recordNews(item, !recordInFeed);

      if (tpl.regimeBias && !useAltRng) {
        for (const rk in tpl.regimeBias) {
          if (Object.prototype.hasOwnProperty.call(this.regimeBias, rk)) {
            this.regimeBias[rk] += tpl.regimeBias[rk];
          }
        }
      }

      // Net daily shock (accounting for immediate + decaying drift - partial overshoot)
      const netFactor = tpl.overshoot ? 0.78 : 0.92;
      const netShock = {};
      for (const k in impacts) {
        netShock[k] = impacts[k] * netFactor;
      }
      return {
        item: item,
        shock: netShock,
        volBoost: tpl.volBoost || 0.35
      };
    }

    // Fast 1-day news step used during multi-year historical pregeneration & fast-day live speeds
    stepDaily(clock, recordInFeed) {
      let shockMap = null;
      let newsItems = null;
      let volBoost = 0;
      let fxVolBoost = 0;
      let cryptoVolBoost = 0;
      const rng = this.rng;
      const arng = this.altRng;

      const addShock = function (map) {
        if (!shockMap) shockMap = Object.create(null);
        for (const k in map) {
          shockMap[k] = (shockMap[k] || 0) + map[k];
        }
      };

      // 1. Equity swan / major news (matches daily arrival rate of stepTick + stepOvernight)
      const pSwan = 1 / 180;
      const pMajor = 1 / 22 + 0.015;
      const uEq = rng.uniform();
      if (uEq < pSwan + pMajor) {
        const tpl = uEq < pSwan ? rng.pick(this._swanTemplates) : rng.pick(this._majorTemplates);
        if (tpl) {
          const res = this._emitDailyMajor(tpl, clock, false, recordInFeed);
          if (res.item) {
            addShock(res.shock);
            volBoost += res.volBoost;
            if (!newsItems) newsItems = [];
            newsItems.push(res.item);
          }
        }
      }

      // Lightweight numeric-only small-news shocks (preserves daily variance without generating 20k unused strings)
      const smallDraws = 2;
      for (let s = 0; s < smallDraws; s++) {
        if (this._smallTemplates.length > 0) {
          const tpl = rng.pick(this._smallTemplates);
          if (tpl && tpl.impacts) {
            const scale = rng.range(0.70, 1.20) * 0.85;
            if (!shockMap) shockMap = Object.create(null);
            for (const k in tpl.impacts) {
              shockMap[k] = (shockMap[k] || 0) + tpl.impacts[k] * scale;
            }
          }
        }
      }
      if (this.stocks.length > 0 && this._stockTemplates.length > 0 && rng.chance(0.75)) {
        const st = this._pickListedAsset(this.stocks, rng, clock);
        const tpl = rng.pick(this._stockTemplates);
        if (st && tpl) {
          if (!shockMap) shockMap = Object.create(null);
          shockMap[st.symbol] = (shockMap[st.symbol] || 0) + tpl.stockShock * rng.range(0.70, 1.20) * 0.85;
        }
      }

      // 2. FX major news (altRng)
      if (this._fxMajorTemplates.length > 0 && arng.chance(1 / 45)) {
        const tpl = arng.pick(this._fxMajorTemplates);
        const res = this._emitDailyMajor(tpl, clock, true, recordInFeed);
        if (res.item) {
          addShock(res.shock);
          fxVolBoost += res.volBoost;
          if (!newsItems) newsItems = [];
          newsItems.push(res.item);
        }
      }

      // 3. Crypto major news (altRng)
      if (this._cryptoMajorTemplates.length > 0 && arng.chance(1 / 28)) {
        const tpl = arng.pick(this._cryptoMajorTemplates);
        const res = this._emitDailyMajor(tpl, clock, true, recordInFeed);
        if (res.item) {
          addShock(res.shock);
          cryptoVolBoost += res.volBoost;
          if (!newsItems) newsItems = [];
          newsItems.push(res.item);
        }
      }

      // 4. Dramatic single-stock extreme catalyst (buyout/squeeze/fraud/product failure) via isolated stockExtRng
      if (this.stocks.length > 0 && this._stockExtremeTemplates.length > 0 && this.stockExtRng.chance(1 / 14)) {
        const tpl = this.stockExtRng.pick(this._stockExtremeTemplates);
        const res = this._emitDailyMajor(tpl, clock, false, recordInFeed, this.stockExtRng);
        if (res.item) {
          addShock(res.shock);
          if (!newsItems) newsItems = [];
          newsItems.push(res.item);
        }
      }

      return { shockMap: shockMap, newsItems: newsItems, volBoost: volBoost, fxVolBoost: fxVolBoost, cryptoVolBoost: cryptoVolBoost };
    }

    _emitFromTemplate(tpl, clock, options) {
      const opts = options || {};
      const useAlt = !!opts.useAltRng || !!tpl.board || !!tpl.coinSpecific;
      const rng = opts.customRng || (useAlt ? this.altRng : this.rng);
      const boardTag = tpl.board || 'equity';
      const extra = {};
      let targetSymbol = null;
      let impacts = {};

      if (tpl.stockSpecific && this.stocks.length > 0) {
        const stock = opts.stock || this._pickListedAsset(this.stocks, rng, clock);
        if (!stock) return { item: null, immediate: {} };
        extra.stockName = stock.name;
        extra.stockSym = stock.symbol;
        targetSymbol = stock.symbol;
        const scale = rng.range(0.75, 1.30);
        impacts[stock.symbol] = tpl.stockShock * scale;
      } else if (tpl.coinSpecific && this.coins.length > 0) {
        const coin = opts.coin || this._pickListedAsset(this.coins, rng, clock);
        if (!coin) return { item: null, immediate: {} };
        extra.coinName = coin.name;
        extra.coinSym = coin.symbol;
        targetSymbol = coin.symbol;
        const scale = rng.range(0.75, 1.30);
        impacts[coin.symbol] = tpl.coinShock * scale;
      } else {
        const scale = rng.range(0.78, 1.28);
        for (const k in tpl.impacts) {
          if (Object.prototype.hasOwnProperty.call(tpl.impacts, k)) {
            impacts[k] = tpl.impacts[k] * scale;
          }
        }
      }

      // Check rumor path
      const canRumor = tpl.rumorable && !opts.forceReal && !opts.isOvernight && rng.chance(0.22);
      if (canRumor) {
        const rumorImpacts = {};
        for (const k in impacts) {
          rumorImpacts[k] = impacts[k] * 0.28;
        }
        const headline = '【传闻】' + fillTemplate(tpl.headline, rng, extra);
        const body = '市场流传未经证实的消息：' + fillTemplate(tpl.body, rng, extra) + ' 资金暂时小幅试探性反应，等待官方确认。';
        const rumorSev = Math.max(1, tpl.severity - 2);
        const item = {
          id: this._nextId++,
          time: clock.totalTicks,
          dateStr: clock.dateStr,
          timeStr: clock.timeStr,
          dayIndex: clock.dayIndex,
          tickOfDay: clock.tickOfDay,
          headline: headline,
          body: body,
          severity: rumorSev,
          sentiment: tpl.sentiment,
          tags: [tpl.cat, '传闻'].concat(targetSymbol ? [targetSymbol] : Object.keys(rumorImpacts).slice(0, 3)),
          impacts: rumorImpacts,
          isBreaking: rumorSev >= 4,
          isRumor: true,
          targetSymbol: targetSymbol
        };
        this._recordNews(item);
        const immediate = this._applyImpactsToState(rumorImpacts, 18, (tpl.volBoost || 0.3) * 0.4, false, boardTag);

        // Schedule confirmation or denial
        const delay = rng.randInt(20, 95);
        this.pendingRumors.push({
          resolveTick: clock.totalTicks + delay,
          template: tpl,
          extra: extra,
          fullImpacts: impacts,
          rumorImpacts: rumorImpacts,
          targetSymbol: targetSymbol,
          useAltRng: useAlt,
          boardTag: boardTag,
          baseHeadline: fillTemplate(tpl.headline, rng, extra),
          baseBody: fillTemplate(tpl.body, rng, extra)
        });
        return { item: item, immediate: immediate };
      }

      // Standard direct event
      const headline = fillTemplate(tpl.headline, rng, extra);
      const body = fillTemplate(tpl.body, rng, extra);
      const item = {
        id: this._nextId++,
        time: clock.totalTicks,
        dateStr: clock.dateStr,
        timeStr: clock.timeStr,
        dayIndex: clock.dayIndex,
        tickOfDay: clock.tickOfDay,
        headline: headline,
        body: body,
        severity: tpl.severity,
        sentiment: tpl.sentiment,
        tags: [tpl.cat].concat(tpl.severity >= 4 ? ['突发'] : []).concat(targetSymbol ? [targetSymbol] : Object.keys(impacts).slice(0, 3)),
        impacts: impacts,
        isBreaking: tpl.severity >= 4,
        isRumor: false,
        targetSymbol: targetSymbol
      };
      this._recordNews(item);

      if (tpl.regimeBias && !useAlt) {
        for (const rk in tpl.regimeBias) {
          if (Object.prototype.hasOwnProperty.call(this.regimeBias, rk)) {
            this.regimeBias[rk] += tpl.regimeBias[rk];
          }
        }
      }

      const immediate = this._applyImpactsToState(impacts, tpl.halfLife, tpl.volBoost, tpl.overshoot, boardTag);
      return { item: item, immediate: immediate };
    }

    _resolveRumor(rumor, clock) {
      const rng = rumor.useAltRng ? this.altRng : this.rng;
      const confirmed = rng.chance(0.60);
      const impacts = {};
      if (confirmed) {
        for (const k in rumor.fullImpacts) {
          impacts[k] = rumor.fullImpacts[k] * 0.80;
        }
      } else {
        for (const k in rumor.rumorImpacts) {
          impacts[k] = -rumor.rumorImpacts[k] * 1.15;
        }
      }
      const sev = confirmed ? rumor.template.severity : Math.max(2, rumor.template.severity - 1);
      const item = {
        id: this._nextId++,
        time: clock.totalTicks,
        dateStr: clock.dateStr,
        timeStr: clock.timeStr,
        dayIndex: clock.dayIndex,
        tickOfDay: clock.tickOfDay,
        headline: (confirmed ? '【证实】' : '【辟谣】') + rumor.baseHeadline,
        body: confirmed
          ? '官方消息正式证实先前传闻。' + rumor.baseBody
          : '相关方面正式出面辟谣，否认此前市场流传消息，资产价格出现反向修正。',
        severity: sev,
        sentiment: confirmed ? rumor.template.sentiment : -rumor.template.sentiment,
        tags: [rumor.template.cat, confirmed ? '证实' : '辟谣'].concat(sev >= 4 ? ['突发'] : []).concat(rumor.targetSymbol ? [rumor.targetSymbol] : []),
        impacts: impacts,
        isBreaking: sev >= 4,
        isRumor: false,
        targetSymbol: rumor.targetSymbol
      };
      this._recordNews(item);
      if (confirmed && rumor.template.regimeBias && !rumor.useAltRng) {
        for (const rk in rumor.template.regimeBias) {
          this.regimeBias[rk] += rumor.template.regimeBias[rk];
        }
      }
      const immediate = this._applyImpactsToState(
        impacts,
        confirmed ? rumor.template.halfLife : 20,
        confirmed ? rumor.template.volBoost : (rumor.useAltRng ? 0.05 : 0.35),
        confirmed && rumor.template.overshoot,
        rumor.boardTag || 'equity'
      );
      return { item: item, immediate: immediate };
    }

    // Called at equity market open (09:30) for potential overnight equity news shock
    // (FX & Crypto trade 24h continuously via stepTick, so they do not inject extra overnight jumps here)
    stepOvernight(clock) {
      const newsItems = [];
      const shockMap = {};
      const rng = this.rng;

      // ~30% chance of small overnight news, ~1.5% chance of major overnight news
      if (rng.chance(0.015)) {
        const tpl = rng.pick(this._majorTemplates);
        const res = this._emitFromTemplate(tpl, clock, { isOvernight: true, forceReal: true });
        if (res.item) {
          newsItems.push(res.item);
          for (const k in res.immediate) shockMap[k] = (shockMap[k] || 0) + res.immediate[k];
        }
      } else if (rng.chance(0.30)) {
        const useStock = this.stocks.length > 0 && rng.chance(0.35);
        const tpl = rng.pick(useStock ? this._stockTemplates : this._smallTemplates);
        const res = this._emitFromTemplate(tpl, clock, { isOvernight: true, forceReal: true });
        if (res.item) {
          newsItems.push(res.item);
          for (const k in res.immediate) shockMap[k] = (shockMap[k] || 0) + res.immediate[k];
        }
      }

      return { newsItems: newsItems, shockMap: shockMap };
    }

    // Called every tick (00:00..23:59). Equity news/drifts run during 09:30..16:30; FX & Crypto run 24h.
    stepTick(clock) {
      let newsItems = null;
      let shockMap = null;
      let volBoost = 0;
      let fxVolBoost = 0;
      let cryptoVolBoost = 0;
      const rng = this.rng;
      const arng = this.altRng;
      const equityOpen = clock.isEquityOpen !== false;

      // 1. Check scheduled calendar events ONLY on scheduled ticks (10:00=600, 10:30=630, 14:00=840)
      const tk = clock.tickOfDay;
      if (tk === 600 || tk === 630 || tk === 840) {
        if (this._lastCalendarGenDay < clock.dayIndex + 10) {
          this._ensureCalendarUpTo(clock.dayIndex + 60);
        }
        for (let i = 0; i < this.calendar.length; i++) {
          const ev = this.calendar[i];
          if (ev.status === 'pending' && ev.dayIndex === clock.dayIndex && ev.tickOfDay === tk) {
            const def = CALENDAR_DEFS.find(function (d) { return d.key === ev.key; });
            if (def) {
              const calRng = def.useAltRng ? arng : rng;
              const u = calRng.uniform();
              const outcome = u < 0.25 ? def.outcomes[0] : (u < 0.75 ? def.outcomes[1] : def.outcomes[2]);
              ev.status = 'released';
              ev.outcomeLabel = outcome.label;
              const scale = calRng.range(0.60, 0.90);
              const scaledImpacts = {};
              for (const k in outcome.impacts) {
                scaledImpacts[k] = outcome.impacts[k] * scale;
              }
              const item = {
                id: this._nextId++,
                time: clock.totalTicks,
                dateStr: clock.dateStr,
                timeStr: clock.timeStr,
                dayIndex: clock.dayIndex,
                tickOfDay: tk,
                headline: outcome.headline,
                body: outcome.body,
                severity: outcome.severity,
                sentiment: outcome.sentiment,
                tags: ['财经日历', ev.title].concat(outcome.severity >= 4 ? ['突发'] : []),
                impacts: scaledImpacts,
                isBreaking: outcome.severity >= 4,
                isRumor: false,
                targetSymbol: null
              };
              this._recordNews(item);
              if (!newsItems) newsItems = [];
              newsItems.push(item);
              const calBoard = def.board || 'equity';
              const vb = calBoard === 'equity' ? (outcome.severity >= 4 ? 0.35 : 0.12) : (outcome.severity >= 4 ? 0.07 : 0.04);
              const imm = this._applyImpactsToState(scaledImpacts, 30, vb, outcome.severity >= 3, calBoard);
              if (!shockMap) shockMap = Object.create(null);
              for (const k in imm) shockMap[k] = (shockMap[k] || 0) + imm[k];
            }
          }
        }
      }

      // 2. Check pending rumors due to resolve (equity rumors wait for stock market open)
      if (this.pendingRumors.length > 0) {
        for (let i = this.pendingRumors.length - 1; i >= 0; i--) {
          const r = this.pendingRumors[i];
          const isAltRumor = r.boardTag === 'fx' || r.boardTag === 'crypto';
          if (!equityOpen && !isAltRumor) continue;
          if (r.resolveTick <= clock.totalTicks) {
            this.pendingRumors.splice(i, 1);
            const res = this._resolveRumor(r, clock);
            if (!newsItems) newsItems = [];
            newsItems.push(res.item);
            if (!shockMap) shockMap = Object.create(null);
            for (const k in res.immediate) shockMap[k] = (shockMap[k] || 0) + res.immediate[k];
          }
        }
      }

      // 3. Poisson random news arrivals (equity only during 09:30..16:30 = 420 ticks/day)
      if (equityOpen) {
        const EQ_TICKS = 420;
        const pSwan = 1 / (180 * EQ_TICKS);
        const pMajor = 1 / (22 * EQ_TICKS);
        const pSmall = 4.0 / EQ_TICKS;

        const uNews = rng.uniform();
        if (uNews < pSwan + pMajor + pSmall) {
          let tpl;
          if (uNews < pSwan) {
            tpl = rng.pick(this._swanTemplates);
          } else if (uNews < pSwan + pMajor) {
            tpl = rng.pick(this._majorTemplates);
          } else {
            const useStock = this.stocks.length > 0 && rng.chance(0.45);
            tpl = rng.pick(useStock ? this._stockTemplates : this._smallTemplates);
          }
          const res = this._emitFromTemplate(tpl, clock);
          if (res.item) {
            if (!newsItems) newsItems = [];
            newsItems.push(res.item);
            if (!shockMap) shockMap = Object.create(null);
            for (const k in res.immediate) shockMap[k] = (shockMap[k] || 0) + res.immediate[k];
          }
        }

        // Rare dramatic single-stock extreme catalyst (buyout / short squeeze / fraud / trial fail)
        if (this.stocks.length > 0 && this._stockExtremeTemplates.length > 0 && this.stockExtRng.chance(1 / (14 * EQ_TICKS))) {
          const tpl = this.stockExtRng.pick(this._stockExtremeTemplates);
          const res = this._emitFromTemplate(tpl, clock, { forceReal: true, customRng: this.stockExtRng });
          if (res.item) {
            if (!newsItems) newsItems = [];
            newsItems.push(res.item);
            if (!shockMap) shockMap = Object.create(null);
            for (const k in res.immediate) shockMap[k] = (shockMap[k] || 0) + res.immediate[k];
          }
        }
      }

      // 3b. Independent 24h FX Poisson & Crypto Poisson (all 1440 ticks/day) via altRng
      const FULL_TICKS = 1440;
      const pFxMajor = 1 / (45 * FULL_TICKS);
      const pFxSmall = 0.75 / FULL_TICKS;
      const uFx = arng.uniform();
      if (uFx < pFxMajor + pFxSmall) {
        const tpl =
          uFx < pFxMajor && this._fxMajorTemplates.length > 0
            ? arng.pick(this._fxMajorTemplates)
            : this._fxTemplates.length > 0
            ? arng.pick(this._fxTemplates)
            : null;
        if (tpl) {
          const res = this._emitFromTemplate(tpl, clock, { useAltRng: true });
          if (res.item) {
            if (!newsItems) newsItems = [];
            newsItems.push(res.item);
            if (!shockMap) shockMap = Object.create(null);
            for (const k in res.immediate) shockMap[k] = (shockMap[k] || 0) + res.immediate[k];
          }
        }
      }
      const pCryptoMajor = 1 / (28 * FULL_TICKS);
      const pCryptoSmall = 1.00 / FULL_TICKS;
      const uCrypto = arng.uniform();
      if (uCrypto < pCryptoMajor + pCryptoSmall) {
        let tpl = null;
        if (uCrypto < pCryptoMajor && this._cryptoMajorTemplates.length > 0) {
          tpl = arng.pick(this._cryptoMajorTemplates);
        } else if (this._cryptoTemplates.length > 0) {
          const useCoin = this.coins.length > 0 && this._coinTemplates.length > 0 && arng.chance(0.40);
          tpl = arng.pick(useCoin ? this._coinTemplates : this._cryptoTemplates);
        }
        if (tpl) {
          const res = this._emitFromTemplate(tpl, clock, { useAltRng: true });
          if (res.item) {
            if (!newsItems) newsItems = [];
            newsItems.push(res.item);
            if (!shockMap) shockMap = Object.create(null);
            for (const k in res.immediate) shockMap[k] = (shockMap[k] || 0) + res.immediate[k];
          }
        }
      }

      // 4. Accumulate persistent decaying drifts & short-term volatility boost (pause equity drifts when stock market closed)
      const dLen = this.activeDrifts.length;
      if (dLen > 0) {
        for (let i = dLen - 1; i >= 0; i--) {
          const d = this.activeDrifts[i];
          const isAltBoard = d.board === 'fx' || d.board === 'crypto';
          if (!equityOpen && !isAltBoard) continue;
          if (!shockMap) shockMap = Object.create(null);
          d.age++;
          const keys = d.keys;
          const vals = d.vals;
          const kLen = keys.length;
          if (d.overshootAt > 0 && !d.overshootTriggered && d.age >= d.overshootAt) {
            d.overshootTriggered = true;
            const pullDecay = Math.pow(0.5, 1 / 18);
            const pullNorm = 1 / (1 - pullDecay);
            const raws = d.rawVals;
            for (let j = 0; j < kLen; j++) {
              vals[j] -= (raws[j] * 0.30) / pullNorm;
            }
          }
          const dec = d.decay;
          for (let j = 0; j < kLen; j++) {
            const key = keys[j];
            const v = vals[j];
            shockMap[key] = (shockMap[key] || 0) + v;
            vals[j] = v * dec;
          }
          if (d.board === 'fx') fxVolBoost += d.volBoost;
          else if (d.board === 'crypto') cryptoVolBoost += d.volBoost;
          else volBoost += d.volBoost;
          d.volBoost *= d.volDecay;
          if (d.age >= d.maxAge) {
            this.activeDrifts.splice(i, 1);
          }
        }
      }

      if (volBoost > 1.5) volBoost = 1.5;
      if (fxVolBoost > 0.8) fxVolBoost = 0.8;
      if (cryptoVolBoost > 1.2) cryptoVolBoost = 1.2;
      return { newsItems: newsItems, shockMap: shockMap, volBoost: volBoost, fxVolBoost: fxVolBoost, cryptoVolBoost: cryptoVolBoost };
    }
  }

  SIM.NewsEngine = NewsEngine;
})(typeof window !== 'undefined' ? window : globalThis);
