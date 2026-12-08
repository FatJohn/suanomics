// analyst tier1／tier2、decomposer、synthesizer、editor、narrative-writer、podcast-writer 共用的思考方法（#234）：baguanomics 從財經直播的思路軌跡歸納的跨題目轉折習慣，
// 取自 run 2026-12-08T02-13-37-825Z 的 compiled/items 方法條目，只收方法名、做法與何時用；軌跡（逐字稿引句與影片連結）不進 repo。
// 方法段不得含阿拉伯數字（編號除外）、英文、引號，也不得含 thinking-methods.test.ts 名單裡的標的名稱；M07 原文的持有者與買方立場已改寫成中性問法。

export interface ThinkingMethod {
  /** baguanomics 方法條目編號，例 'M01' */
  id: string
  name: string
  description: string
  whenToUse: string
}

export const THINKING_METHODS: readonly ThinkingMethod[] = [
  {
    id: 'M01',
    name: '拆開內部結構辨輪動或全面撤退',
    description: '遇到整體指數下跌，不直接接受整體數字，改拿不同加權方式、個股中位數、產業與市場分布對照。看跌幅是集中在前期漲最多的少數群體，還是普遍擴散。',
    whenToUse: '大盤或某個板塊下跌，要分辨是資金換位還是全面撤退時。',
  },
  {
    id: 'M02',
    name: '逐層排除後鎖定剩下的風險',
    description: '依序檢查籌碼是否清洗、估值是否已消化，這些層面確認後，把剩下的壓力歸到基本面獲利。再追問基本面是放慢還是惡化。',
    whenToUse: '下跌之後想判斷還有沒有進一步風險、風險落在哪一層時。',
  },
  {
    id: 'M03',
    name: '先排除流行說法再找共同原因',
    description: '拿外界流行的單點解釋，檢查它能否同時說明所有受影響的對象與時間點。解釋不了就排除，轉去找時間上吻合的共同因素。',
    whenToUse: '各方給出的下跌或賣壓原因互相衝突、都不夠完整時。',
  },
  {
    id: 'M04',
    name: '區分時間延後與需求消失',
    description: '遇到獲利或訂單下修的說法，先問這是建置或出貨節奏放慢，還是需求與獲利本身不見了。前者只是遞延，後者才是性質不同的壓力。',
    whenToUse: '基本面出現下修、延後或缺貨訊號，要判斷利空有多重時。',
  },
  {
    id: 'M05',
    name: '把對立說法推到底再反駁',
    description: '先把對方或某個假設的邏輯完整講出來，再用已發生的事實或極端情境檢驗。若假設成立應該出現什麼結果，結果卻沒出現，就直接推翻。',
    whenToUse: '聽到一個聽起來合理、但推論可能跳太快的說法時。',
  },
  {
    id: 'M06',
    name: '拿歷史相似時期對照並找出不同',
    description: '挑出外觀相近的過去時期，逐項用跨資產或基本面資料對照。接著主動找出類比失效的例外與這次的差異，再決定類比能用到哪裡。',
    whenToUse: '想判斷眼前行情像過去哪一種局面，又怕類比過度時。',
  },
  {
    id: 'M07',
    name: '拉長時間尺度重看當下',
    description: '當短期走勢讓人覺得難受或不合理，把時間軸拉到更久之後回頭看。問自己屆時這段走勢還重不重要，放進更長的趨勢裡又代表什麼。',
    whenToUse: '短期漲跌或盤整讓人焦慮、懷疑自己判斷時。',
  },
  {
    id: 'M08',
    name: '證據不足就降低結論強度',
    description: '推論到關鍵處，檢查手上證據能不能連到結論。連不上就明講無法證實，只保留證據撐得起的那一層說法。',
    whenToUse: '推論很有說服力，但缺乏直接證據或資訊被封閉時。',
  },
  {
    id: 'M09',
    name: '兩個規律打架就取折衷',
    description: '拿不同週期或規律交叉檢驗，若指向相反方向，就明說它們互相拉扯。不硬選邊，改給折衷的判斷，並指出接下來要看哪個變數決定方向。',
    whenToUse: '季節性、週期、乖離等規律給出相反訊號時。',
  },
  {
    id: 'M10',
    name: '站在當事人誘因推演行為',
    description: '先問當事人真正在乎的資產或損失是什麼，再推他最可能怎麼做。用這個誘因判斷對方會撐下去、收手，還是另有顧慮。',
    whenToUse: '要預測政策、機構或關鍵人物下一步行動時。',
  },
  {
    id: 'M11',
    name: '用實際交易或官方資料驗證傳聞',
    description: '聽到某個說法或猜測時，不停在推論上，去找可以查證的實際交易紀錄、累計規模或官方態度。再用資料確認說法成不成立。',
    whenToUse: '市場流傳某方在行動或某事會發生，但缺乏證實時。',
  },
  {
    id: 'M12',
    name: '找對照基準衡量數字大小',
    description: '看到某個數字時，不直接說多或少，先找過去相似時期、其他市場或其他資產當基準。用對照結果判斷它算不算異常。',
    whenToUse: '面對單看一個數字、無法判斷高低或異常與否時。',
  },
  {
    id: 'M13',
    name: '指標不夠就補上第二個視角',
    description: '發現某個指標單看會誤導，就拆出它的定義或分母，再補上成長率或另一指標互相驗證。確認兩者其實同時成立，不下單一指標的結論。',
    whenToUse: '某個估值或總體指標與現實矛盾，或讓人誤以為便宜或昂貴時。',
  },
  {
    id: 'M14',
    name: '問股價已先反映到多遠',
    description: '遇到基本面還好、股價卻先跌或先漲的背離，改問市場已經提前反映到哪一段。用過去循環的領先幅度當基準，檢查這次有沒有領先更多或過度。',
    whenToUse: '報價、獲利與股價走勢互相背離，想解釋為何股價不跟基本面時。',
  },
  {
    id: 'M15',
    name: '同個機制反向推演副作用',
    description: '把用來解釋某現象的機制倒過來推，看方向相反時會有什麼後果。也用心理或行為的反面，檢查原本的看法有沒有漏掉副作用。',
    whenToUse: '說明某政策、持股結構或心理狀態的利弊，擔心只看了單邊時。',
  },
  {
    id: 'M16',
    name: '不確定時列情境找決定性變數',
    description: '當事件牽涉多方、結果不明，把後續走向拆成樂觀、中性、悲觀等情境。再收斂出真正決定走向的那個變數，其他因素暫時擺一邊。',
    whenToUse: '財報、政治或外資動向等多重不確定同時存在，難以直接下判斷時。',
  },
  {
    id: 'M17',
    name: '用生活比喻落地抽象結論',
    description: '推論到抽象處，找貼近日常的比喻，如人際、買賣、釀酒或滾雪球等，把機制講直觀。再用比喻推出結論的含義。',
    whenToUse: '要把複雜的市場機制或心態問題講給一般投資人聽時。',
  },
]

function renderThinkingMethodsSection(methods: readonly ThinkingMethod[]): string {
  const lines = [
    '# 思考方法',
    '',
    '推理時用下列轉折習慣檢查自己的推論；只在情境符合該條何時用的描述時套用，不硬套，也不在輸出裡寫出方法名。方法只決定怎麼檢查推論，數字、事件與來源仍只能取自輸入材料，材料沒有的對照基準不自行補寫。',
  ]
  for (const m of methods)
    lines.push('', `### ${m.id} ${m.name}`, `- 做法：${m.description}`, `- 何時用：${m.whenToUse}`)
  return lines.join('\n')
}

export const THINKING_METHODS_SECTION = renderThinkingMethodsSection(THINKING_METHODS)

// editor、narrative-writer、podcast-writer 寫的是讀者看得到的文字、工作是轉述上游推論：方法若被拿來生出新因果、
// 已反映程度或拉長看的安撫句，這類換句話說的走向判斷不含禁用語，compliance gate 擋不到（#234 fresh review）。
export const WRITER_THINKING_METHODS_GUARD = `# 思考方法的使用界線
你寫的是讀者看得到的文字：下面的思考方法只用來檢查輸入材料裡已有的推論與因果站不站得住，不據此新增輸入材料沒有的因果，也不把方法的結論寫成走向、已反映程度、時點或安撫讀者的說法。`

export const WRITER_THINKING_METHODS_SECTION = [WRITER_THINKING_METHODS_GUARD, THINKING_METHODS_SECTION].join('\n\n')
