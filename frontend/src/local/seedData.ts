import type { KnowledgeItemDto } from '../types'
import { createInitialMemoryState } from './fsrs'

export interface LocalDeck {
  id: string
  name: string
  description: string
  moduleType: string
  dailyNewLimit: number
  targetRetention: number
  createdAt: string
  updatedAt: string
}

export function buildSeedData(now: Date = new Date()): { decks: LocalDeck[]; items: KnowledgeItemDto[] } {
  const nowIso = now.toISOString()

  const decks: LocalDeck[] = [
    {
      id: 'deck-vocab-core',
      name: '核心编程英语词汇',
      description: '高频软件工程与计算机科学核心英文词汇',
      moduleType: 'vocab',
      dailyNewLimit: 20,
      targetRetention: 0.9,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'deck-java-qa',
      name: 'Java 高频面试八股',
      description: '集合、并发、JVM、Spring 核心机制与追问',
      moduleType: 'java_qa',
      dailyNewLimit: 10,
      targetRetention: 0.9,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'deck-csharp-qa',
      name: 'C# / .NET 核心精要',
      description: 'CLR、GC、async/await、DI 与 EF Core 底层原理',
      moduleType: 'csharp_qa',
      dailyNewLimit: 10,
      targetRetention: 0.9,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'deck-algo-templates',
      name: '高频算法模板',
      description: '面试常考算法套路、复杂度与边界条件',
      moduleType: 'algorithm',
      dailyNewLimit: 8,
      targetRetention: 0.9,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ]

  let seq = 0
  const makeItem = (
    deck: LocalDeck,
    title: string,
    tags: string[],
    payload: Record<string, any>,
    difficultyHint: number
  ): KnowledgeItemDto => {
    seq++
    const ts = new Date(now.getTime() + seq).toISOString()
    return {
      id: `seed-item-${seq}`,
      deckId: deck.id,
      moduleType: deck.moduleType,
      title,
      tags,
      payload,
      difficultyHint,
      sourceRef: 'seed',
      createdAt: ts,
      updatedAt: ts,
      memoryState: createInitialMemoryState(now),
    }
  }

  const [vocabDeck, javaDeck, csharpDeck, algoDeck] = decks

  const items: KnowledgeItemDto[] = [
    // Vocab (5)
    makeItem(vocabDeck, 'idempotent', ['backend', 'api'], {
      word: 'idempotent',
      phonetic: '/ˌaɪdəmˈpoʊtənt/',
      pos: 'adj.',
      meaningZh: '幂等的',
      rootsAffixes: 'idem (相同) + potent (力量/作用)',
      examples: ['PUT requests should be idempotent so retries do not create duplicate records.'],
      synonyms: ['repeatable'],
      mnemonic: '执行一次和执行很多次，产生的力量(potent)完全相同(idem)。',
    }, 2),
    makeItem(vocabDeck, 'ephemeral', ['cloud', 'system'], {
      word: 'ephemeral',
      phonetic: '/ɪˈfemərəl/',
      pos: 'adj.',
      meaningZh: '短暂的；临时的',
      rootsAffixes: 'epi (在……上) + hemera (一天)',
      examples: ['Containers often rely on ephemeral storage that disappears when the pod restarts.'],
      synonyms: ['transient', 'short-lived'],
      mnemonic: 'epi(在)+hemeral(一天)，像蜉蝣一样只存在短暂一天。',
    }, 3),
    makeItem(vocabDeck, 'concurrency', ['backend', 'threading'], {
      word: 'concurrency',
      phonetic: '/kənˈkɜːrənsi/',
      pos: 'n.',
      meaningZh: '并发；并发性',
      rootsAffixes: 'con (共同) + curr (跑) + ency (名词后缀)',
      examples: ['High concurrency requires careful synchronization around shared mutable state.'],
      synonyms: ['simultaneity'],
      mnemonic: 'con(一起)+curr(奔跑)，多个任务在同一时间段交替推进。',
    }, 2),
    makeItem(vocabDeck, 'polymorphism', ['oop', 'language'], {
      word: 'polymorphism',
      phonetic: '/ˌpɑːliˈmɔːrfɪzəm/',
      pos: 'n.',
      meaningZh: '多态；多态性',
      rootsAffixes: 'poly (多) + morph (形态) + ism (主义/特性)',
      examples: ['Polymorphism lets callers program against interfaces instead of concrete classes.'],
      synonyms: ['dynamic dispatch'],
      mnemonic: 'poly(多)+morph(形态)，同一接口在运行时表现出多种形态。',
    }, 2),
    makeItem(vocabDeck, 'deterministic', ['cs', 'testing'], {
      word: 'deterministic',
      phonetic: '/dɪˌtɜːrmɪˈnɪstɪk/',
      pos: 'adj.',
      meaningZh: '确定性的',
      rootsAffixes: 'de + termin (边界/决定) + istic',
      examples: ['A deterministic function always returns the same output for the same input.'],
      synonyms: ['predictable'],
      mnemonic: '结果被边界(termin)唯一决定，输入相同输出必然相同。',
    }, 3),

    // Java QA (4)
    makeItem(javaDeck, 'HashMap 底层原理与扩容机制', ['java', 'collections'], {
      question: '请解释 JDK 8 中 HashMap 的底层数据结构、PUT 流程以及扩容机制。',
      answerSummary:
        '数组 + 链表 + 红黑树。默认容量16、负载因子0.75；链表长度>=8且数组长度>=64时树化，<=6退化。扩容2倍，JDK8通过高位掩码(e.hash & oldCap)免重算hash将元素分流到原位或原位+oldCap。',
      rubricPoints: [
        { key: '数据结构', description: '数组+链表+红黑树，树化阈值8且数组>=64，退化阈值6', weight: 1.5 },
        { key: '扰动函数', description: 'key.hashCode() 高16位与低16位异或，减少哈希冲突', weight: 1.0 },
        { key: '扩容机制', description: '容量为2的幂，负载因子0.75，扩容2倍并用 hash & oldCap 判断是否迁移', weight: 1.5 },
        { key: '尾插法', description: 'JDK 8 改为尾插法，避免多线程扩容死链但仍非线程安全', weight: 1.0 },
      ],
      pitfalls: ['误以为链表达到8就一定树化（忽略数组长度64）', '认为JDK8的HashMap已经线程安全'],
      followUps: ['为什么容量必须是2的幂？', 'ConcurrentHashMap 在 JDK 8 中是如何保证并发安全的？'],
      codeSnippet: '',
    }, 3),
    makeItem(javaDeck, 'JVM 垃圾回收与 G1/ZGC 对比', ['java', 'jvm'], {
      question: '简述 G1 与 ZGC 的核心设计差异以及各自适用场景。',
      answerSummary:
        'G1 基于 Region 分区并预测停顿时间，使用筛选回收（Copying）兼顾吞吐量与可控停顿（几十ms）；ZGC 采用着色指针与读屏障，实现几乎全阶段并发整理，停顿通常<1ms，支持超大堆。',
      rubricPoints: [
        { key: 'G1 特点', description: 'Region 分区、Remembered Set、Pause Prediction Model 可控停顿', weight: 1.5 },
        { key: 'ZGC 核心技术', description: 'Colored Pointers 着色指针 + Load Barrier 读屏障实现并发转移', weight: 1.5 },
        { key: '停顿与场景', description: 'G1 适合数GB~数十GB且兼顾吞吐；ZGC 适合超低延迟(<1ms)与超大堆', weight: 1.0 },
      ],
      pitfalls: ['混淆 CMS（标记-清除有碎片）与 G1（整体标记-整理/局部复制）'],
      followUps: ['什么是三色标记法？漏标问题如何解决？'],
      codeSnippet: '',
    }, 4),
    makeItem(javaDeck, 'synchronized 锁升级过程', ['java', 'concurrency'], {
      question: '请说明 synchronized 在 HotSpot 中从无锁到重量级锁的升级过程。',
      answerSummary:
        '无锁 -> 偏向锁（Mark Word 记录线程ID，JDK15后默认禁用）-> 轻量级锁（栈帧 Lock Record + CAS 自旋）-> 重量级锁（ObjectMonitor 互斥量与线程阻塞队列）。',
      rubricPoints: [
        { key: '对象头MarkWord', description: '锁状态存储在对象头 Mark Word 中', weight: 1.0 },
        { key: '升级链路', description: '无锁 -> 偏向锁 -> 轻量级锁(CAS/自旋) -> 重量级锁(Monitor)', weight: 2.0 },
        { key: '不可逆性', description: '通常只升级不降级，仅在 STW 时可能出现锁降级', weight: 1.0 },
      ],
      pitfalls: ['把轻量级锁和偏向锁的触发条件混淆'],
      followUps: ['ReentrantLock 与 synchronized 的本质区别是什么？'],
      codeSnippet: '',
    }, 3),
    makeItem(javaDeck, 'Spring Bean 生命周期与循环依赖', ['java', 'spring'], {
      question: 'Spring 是如何通过三级缓存解决单例 Bean 的循环依赖的？',
      answerSummary:
        '三级缓存为 singletonObjects（成品）、earlySingletonObjects（半成品/早期代理）、singletonFactories（ObjectFactory）。关键在于第三级缓存支持提前执行 AOP 动态代理，且构造器注入无法通过三级缓存解决。',
      rubricPoints: [
        { key: '三级缓存职责', description: '区分成品池、早期对象池、工厂池的作用', weight: 1.5 },
        { key: '为何需要三级', description: '第三级工厂延迟生成代理对象，避免破坏Bean生命周期规范', weight: 1.5 },
        { key: '限制条件', description: '仅支持单例 setter/字段注入，构造器注入与 prototype 无法解决', weight: 1.0 },
      ],
      pitfalls: ['误以为二级缓存永远无法解决（忽略了 AOP 代理时机）'],
      followUps: ['BeanPostProcessor 在生命周期的哪个阶段生效？'],
      codeSnippet: '',
    }, 4),

    // C# / .NET QA (4)
    makeItem(csharpDeck, 'async/await 状态机与 ConfigureAwait 原理', ['csharp', 'async'], {
      question: '请解释 C# 中 async/await 的编译原理，以及 ConfigureAwait(false) 的作用。',
      answerSummary:
        '编译器将 async 方法改写为实现 IAsyncStateMachine 的状态机结构体，await 处拆分 MoveNext 回调。SynchronizationContext 决定恢复执行的上下文；类库中使用 ConfigureAwait(false) 可避免不必要的上下文切换并降低死锁风险。',
      rubricPoints: [
        { key: '状态机', description: '编译器生成 IAsyncStateMachine（Release下为struct），通过 MoveNext 驱动', weight: 1.5 },
        { key: '非线程阻塞', description: 'await 释放当前线程，等待完成后由回调或线程池继续执行', weight: 1.0 },
        { key: 'ConfigureAwait', description: '控制是否捕获 SynchronizationContext；ASP.NET Core 已无默认同步上下文，但类库仍推荐', weight: 1.5 },
      ],
      pitfalls: ['误以为 async/await 会自动创建新线程', '在同步代码中 .Result/.Wait() 引发死锁'],
      followUps: ['ValueTask 相比 Task 解决什么问题？什么时候不该用 ValueTask？'],
      codeSnippet:
        'public async Task<string> FetchAsync(CancellationToken ct)\n{\n    var data = await httpClient.GetStringAsync(url, ct).ConfigureAwait(false);\n    return data.Trim();\n}',
    }, 3),
    makeItem(csharpDeck, 'CLR 垃圾回收三代模型与 LOH', ['csharp', 'gc'], {
      question: '简述 .NET CLR GC 的分代模型、LOH（大对象堆）特点及触发条件。',
      answerSummary:
        '分 Gen0/Gen1/Gen2 三代，基于绝大多数对象朝生夕死的弱分代假设。>=85000 字节的对象直接进入 LOH（归属 Gen2），默认不压缩以减少拷贝开销。常见触发源：Gen0 分配满、内存压力或显式 GC.Collect。',
      rubricPoints: [
        { key: '三代模型', description: 'Gen0(短命新对象) -> Gen1(缓冲) -> Gen2(长寿对象)', weight: 1.5 },
        { key: 'LOH 阈值与策略', description: '>=85KB 进入 LOH，默认仅标记清除不压缩，易产生碎片', weight: 1.5 },
        { key: 'STW 与后台GC', description: '工作站/服务器GC模式，Gen2 可使用 Background GC 减少停顿', weight: 1.0 },
      ],
      pitfalls: ['频繁创建大数组导致 Gen2 GC 飙升，应考虑 ArrayPool<T>.Shared'],
      followUps: ['IDisposable 与 Finalizer（析构函数）有何区别？'],
      codeSnippet: '',
    }, 3),
    makeItem(csharpDeck, 'ASP.NET Core DI 三种生命周期与 Captive Dependency', ['dotnet', 'di'], {
      question: 'ASP.NET Core 依赖注入的三种生命周期是什么？什么是 Captive Dependency（捕获依赖）？',
      answerSummary:
        'Transient（每次请求解析都新建）、Scoped（同一 HTTP 请求/作用域内单例）、Singleton（应用进程内单例）。Captive Dependency 是指生命周期更长的服务（如 Singleton）持有了生命周期更短的服务（如 Scoped），会导致状态泄漏或线程安全问题。',
      rubricPoints: [
        { key: '三种生命周期', description: '准确说明 Transient / Scoped / Singleton 的实例范围', weight: 1.5 },
        { key: '捕获依赖定义', description: 'Singleton 注入 Scoped 会导致 Scoped 被永久囚禁在单例中', weight: 1.5 },
        { key: '解决方案', description: '注入 IServiceScopeFactory 在需要时手动 CreateScope', weight: 1.0 },
      ],
      pitfalls: ['在后台 HostedService 中直接构造函数注入 DbContext'],
      followUps: ['如何利用 IEnumerable<T> 实现策略/插件模式？'],
      codeSnippet: '',
    }, 2),
    makeItem(csharpDeck, 'EF Core 变更追踪与 AsNoTracking / IQueryable 延迟执行', ['dotnet', 'efcore'], {
      question: 'EF Core 中 AsNoTracking() 有什么收益？IQueryable 和 IEnumerable 的核心区别是什么？',
      answerSummary:
        'AsNoTracking 跳过 Change Tracker 快照与身份映射，显著降低只读查询的内存与 CPU 开销。IQueryable 携带表达式树，由 EF Core 翻译成 SQL 在数据库端执行（延迟执行）；IEnumerable 在内存中执行 LINQ，易导致全表拉取。',
      rubricPoints: [
        { key: 'AsNoTracking', description: '免去快照追踪，适合只读接口与列表查询', weight: 1.0 },
        { key: '延迟执行', description: '组合 Where/OrderBy 时不立即查库，在 ToList/First/foreach 时物化', weight: 1.5 },
        { key: '表达式树', description: 'IQueryable<T> 用 Expression 翻译 SQL；IEnumerable<T> 走内存委托', weight: 1.5 },
      ],
      pitfalls: ['过早调用 .ToList() 再 Filter 导致大量无关数据进入内存'],
      followUps: ['什么是 N+1 查询问题？在 EF Core 中如何排查与优化？'],
      codeSnippet: '',
    }, 3),

    // Algorithm (3)
    makeItem(algoDeck, '二分查找左右边界模板', ['binary-search', 'array'], {
      name: '二分查找左右边界模板',
      pattern: '二分查找 (Binary Search)',
      difficulty: 'Medium',
      coreIdea:
        '使用闭区间 [left, right] 或左闭右开 [left, right)。求左边界时命中目标仍收缩 right = mid - 1，循环结束检查 left 越界与是否等于 target。',
      timeComplexity: 'O(log n)',
      spaceComplexity: 'O(1)',
      edgeCases: ['数组为空', '目标值小于最小值或大于最大值导致越界', 'mid 计算防溢出 left + (right - left) / 2'],
      language: 'csharp',
      templateCode:
        'int LowerBound(int[] nums, int target)\n{\n    int l = 0, r = nums.Length;\n    while (l < r)\n    {\n        int mid = l + (r - l) / 2;\n        if (nums[mid] >= target) r = mid;\n        else l = mid + 1;\n    }\n    return l;\n}',
    }, 3),
    makeItem(algoDeck, '滑动窗口最长无重复子串', ['sliding-window', 'string'], {
      name: '无重复字符的最长子串',
      pattern: '滑动窗口 (Sliding Window)',
      difficulty: 'Medium',
      coreIdea: '右指针不断扩张并记录字符最新位置/频次；当出现重复字符时，左指针单调右移直至窗口内无重复，同时更新最大长度。',
      timeComplexity: 'O(n)',
      spaceComplexity: 'O(min(n, k))',
      edgeCases: ['空字符串返回 0', '左指针不能回退（Math.Max(left, lastIdx + 1)）', '全相同字符'],
      language: 'csharp',
      templateCode:
        'int LengthOfLongestSubstring(string s)\n{\n    var last = new Dictionary<char, int>();\n    int left = 0, ans = 0;\n    for (int right = 0; right < s.Length; right++)\n    {\n        if (last.TryGetValue(s[right], out var idx))\n            left = Math.Max(left, idx + 1);\n        last[s[right]] = right;\n        ans = Math.Max(ans, right - left + 1);\n    }\n    return ans;\n}',
    }, 2),
    makeItem(algoDeck, '单调栈求下一个更大元素', ['monotonic-stack', 'array'], {
      name: '每日温度 / 下一个更大元素',
      pattern: '单调栈 (Monotonic Stack)',
      difficulty: 'Medium',
      coreIdea: '维护一个存储下标的单调递减栈。遍历当前元素时，只要它大于栈顶下标对应的值，就不断弹出栈顶并结算答案，随后当前下标入栈。',
      timeComplexity: 'O(n)',
      spaceComplexity: 'O(n)',
      edgeCases: ['栈内应存下标而非值以便算距离', '遍历结束仍留在栈内的元素答案为 0/-1', '相等元素是否弹出取决于严格大于还是大于等于'],
      language: 'csharp',
      templateCode:
        'int[] DailyTemperatures(int[] temps)\n{\n    var ans = new int[temps.Length];\n    var stack = new Stack<int>();\n    for (int i = 0; i < temps.Length; i++)\n    {\n        while (stack.Count > 0 && temps[i] > temps[stack.Peek()])\n        {\n            var prev = stack.Pop();\n            ans[prev] = i - prev;\n        }\n        stack.Push(i);\n    }\n    return ans;\n}',
    }, 3),
  ]

  return { decks, items }
}
