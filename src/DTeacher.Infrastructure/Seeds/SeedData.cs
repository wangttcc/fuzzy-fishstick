using System.Text.Json;
using DTeacher.Core.Entities;
using DTeacher.Core.Modules;
using DTeacher.Core.Srs;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Infrastructure.Seeds;

public static class SeedData
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    public static async Task EnsureSeededAsync(DTeacherDbContext db, CancellationToken ct = default)
    {
        if (await db.Decks.AnyAsync(ct)) return;

        var now = DateTimeOffset.UtcNow;

        var vocabDeck = new Deck
        {
            Id = "deck-vocab-core",
            Name = "核心编程英语词汇",
            Description = "高频软件工程与计算机科学核心英文词汇",
            ModuleType = "vocab",
            DailyNewLimit = 20,
            TargetRetention = 0.9,
            CreatedAt = now,
            UpdatedAt = now
        };

        var javaDeck = new Deck
        {
            Id = "deck-java-qa",
            Name = "Java 高频面试八股",
            Description = "集合、并发、JVM、Spring 核心机制与追问",
            ModuleType = "java_qa",
            DailyNewLimit = 10,
            TargetRetention = 0.9,
            CreatedAt = now,
            UpdatedAt = now
        };

        var csharpDeck = new Deck
        {
            Id = "deck-csharp-qa",
            Name = "C# / .NET 核心精要",
            Description = "CLR、GC、async/await、DI 与 EF Core 底层原理",
            ModuleType = "csharp_qa",
            DailyNewLimit = 10,
            TargetRetention = 0.9,
            CreatedAt = now,
            UpdatedAt = now
        };

        var algoDeck = new Deck
        {
            Id = "deck-algo-templates",
            Name = "高频算法模板",
            Description = "面试常考算法套路、复杂度与边界条件",
            ModuleType = "algorithm",
            DailyNewLimit = 8,
            TargetRetention = 0.9,
            CreatedAt = now,
            UpdatedAt = now
        };

        db.Decks.AddRange(vocabDeck, javaDeck, csharpDeck, algoDeck);

        var items = new List<KnowledgeItem>
        {
            // Vocab (5)
            CreateItem(vocabDeck, "idempotent", ["backend", "api"], new VocabPayload
            {
                Word = "idempotent",
                Phonetic = "/ˌaɪdəmˈpoʊtənt/",
                Pos = "adj.",
                MeaningZh = "幂等的",
                RootsAffixes = "idem (相同) + potent (力量/作用)",
                Examples = ["PUT requests should be idempotent so retries do not create duplicate records."],
                Synonyms = ["repeatable"],
                Mnemonic = "执行一次和执行很多次，产生的力量(potent)完全相同(idem)。"
            }, 2, now),
            CreateItem(vocabDeck, "ephemeral", ["cloud", "system"], new VocabPayload
            {
                Word = "ephemeral",
                Phonetic = "/ɪˈfemərəl/",
                Pos = "adj.",
                MeaningZh = "短暂的；临时的",
                RootsAffixes = "epi (在……上) + hemera (一天)",
                Examples = ["Containers often rely on ephemeral storage that disappears when the pod restarts."],
                Synonyms = ["transient", "short-lived"],
                Mnemonic = "epi(在)+hemeral(一天)，像蜉蝣一样只存在短暂一天。"
            }, 3, now),
            CreateItem(vocabDeck, "concurrency", ["backend", "threading"], new VocabPayload
            {
                Word = "concurrency",
                Phonetic = "/kənˈkɜːrənsi/",
                Pos = "n.",
                MeaningZh = "并发；并发性",
                RootsAffixes = "con (共同) + curr (跑) + ency (名词后缀)",
                Examples = ["High concurrency requires careful synchronization around shared mutable state."],
                Synonyms = ["simultaneity"],
                Mnemonic = "con(一起)+curr(奔跑)，多个任务在同一时间段交替推进。"
            }, 2, now),
            CreateItem(vocabDeck, "polymorphism", ["oop", "language"], new VocabPayload
            {
                Word = "polymorphism",
                Phonetic = "/ˌpɑːliˈmɔːrfɪzəm/",
                Pos = "n.",
                MeaningZh = "多态；多态性",
                RootsAffixes = "poly (多) + morph (形态) + ism (主义/特性)",
                Examples = ["Polymorphism lets callers program against interfaces instead of concrete classes."],
                Synonyms = ["dynamic dispatch"],
                Mnemonic = "poly(多)+morph(形态)，同一接口在运行时表现出多种形态。"
            }, 2, now),
            CreateItem(vocabDeck, "deterministic", ["cs", "testing"], new VocabPayload
            {
                Word = "deterministic",
                Phonetic = "/dɪˌtɜːrmɪˈnɪstɪk/",
                Pos = "adj.",
                MeaningZh = "确定性的",
                RootsAffixes = "de + termin (边界/决定) + istic",
                Examples = ["A deterministic function always returns the same output for the same input."],
                Synonyms = ["predictable"],
                Mnemonic = "结果被边界(termin)唯一决定，输入相同输出必然相同。"
            }, 3, now),

            // Java QA (4)
            CreateItem(javaDeck, "HashMap 底层原理与扩容机制", ["java", "collections"], new RubricQaPayload
            {
                Question = "请解释 JDK 8 中 HashMap 的底层数据结构、PUT 流程以及扩容机制。",
                AnswerSummary = "数组 + 链表 + 红黑树。默认容量16、负载因子0.75；链表长度>=8且数组长度>=64时树化，<=6退化。扩容2倍，JDK8通过高位掩码(e.hash & oldCap)免重算hash将元素分流到原位或原位+oldCap。",
                RubricPoints =
                [
                    new("数据结构", "数组+链表+红黑树，树化阈值8且数组>=64，退化阈值6", 1.5),
                    new("扰动函数", "key.hashCode() 高16位与低16位异或，减少哈希冲突", 1.0),
                    new("扩容机制", "容量为2的幂，负载因子0.75，扩容2倍并用 hash & oldCap 判断是否迁移", 1.5),
                    new("尾插法", "JDK 8 改为尾插法，避免多线程扩容死链但仍非线程安全", 1.0)
                ],
                Pitfalls = ["误以为链表达到8就一定树化（忽略数组长度64）", "认为JDK8的HashMap已经线程安全"],
                FollowUps = ["为什么容量必须是2的幂？", "ConcurrentHashMap 在 JDK 8 中是如何保证并发安全的？"]
            }, 3, now),
            CreateItem(javaDeck, "JVM 垃圾回收与 G1/ZGC 对比", ["java", "jvm"], new RubricQaPayload
            {
                Question = "简述 G1 与 ZGC 的核心设计差异以及各自适用场景。",
                AnswerSummary = "G1 基于 Region 分区并预测停顿时间，使用筛选回收（Copying）兼顾吞吐量与可控停顿（几十ms）；ZGC 采用着色指针与读屏障，实现几乎全阶段并发整理，停顿通常<1ms，支持超大堆。",
                RubricPoints =
                [
                    new("G1 特点", "Region 分区、Remembered Set、Pause Prediction Model 可控停顿", 1.5),
                    new("ZGC 核心技术", "Colored Pointers 着色指针 + Load Barrier 读屏障实现并发转移", 1.5),
                    new("停顿与场景", "G1 适合数GB~数十GB且兼顾吞吐；ZGC 适合超低延迟(<1ms)与超大堆", 1.0)
                ],
                Pitfalls = ["混淆 CMS（标记-清除有碎片）与 G1（整体标记-整理/局部复制）"],
                FollowUps = ["什么是三色标记法？漏标问题如何解决？"]
            }, 4, now),
            CreateItem(javaDeck, "synchronized 锁升级过程", ["java", "concurrency"], new RubricQaPayload
            {
                Question = "请说明 synchronized 在 HotSpot 中从无锁到重量级锁的升级过程。",
                AnswerSummary = "无锁 -> 偏向锁（Mark Word 记录线程ID，JDK15后默认禁用）-> 轻量级锁（栈帧 Lock Record + CAS 自旋）-> 重量级锁（ObjectMonitor 互斥量与线程阻塞队列）。",
                RubricPoints =
                [
                    new("对象头MarkWord", "锁状态存储在对象头 Mark Word 中", 1.0),
                    new("升级链路", "无锁 -> 偏向锁 -> 轻量级锁(CAS/自旋) -> 重量级锁(Monitor)", 2.0),
                    new("不可逆性", "通常只升级不降级，仅在 STW 时可能出现锁降级", 1.0)
                ],
                Pitfalls = ["把轻量级锁和偏向锁的触发条件混淆"],
                FollowUps = ["ReentrantLock 与 synchronized 的本质区别是什么？"]
            }, 3, now),
            CreateItem(javaDeck, "Spring Bean 生命周期与循环依赖", ["java", "spring"], new RubricQaPayload
            {
                Question = "Spring 是如何通过三级缓存解决单例 Bean 的循环依赖的？",
                AnswerSummary = "三级缓存为 singletonObjects（成品）、earlySingletonObjects（半成品/早期代理）、singletonFactories（ObjectFactory）。关键在于第三级缓存支持提前执行 AOP 动态代理，且构造器注入无法通过三级缓存解决。",
                RubricPoints =
                [
                    new("三级缓存职责", "区分成品池、早期对象池、工厂池的作用", 1.5),
                    new("为何需要三级", "第三级工厂延迟生成代理对象，避免破坏Bean生命周期规范", 1.5),
                    new("限制条件", "仅支持单例 setter/字段注入，构造器注入与 prototype 无法解决", 1.0)
                ],
                Pitfalls = ["误以为二级缓存永远无法解决（忽略了 AOP 代理时机）"],
                FollowUps = ["BeanPostProcessor 在生命周期的哪个阶段生效？"]
            }, 4, now),

            // C# / .NET QA (4)
            CreateItem(csharpDeck, "async/await 状态机与 ConfigureAwait 原理", ["csharp", "async"], new RubricQaPayload
            {
                Question = "请解释 C# 中 async/await 的编译原理，以及 ConfigureAwait(false) 的作用。",
                AnswerSummary = "编译器将 async 方法改写为实现 IAsyncStateMachine 的状态机结构体，await 处拆分 MoveNext 回调。SynchronizationContext 决定恢复执行的上下文；类库中使用 ConfigureAwait(false) 可避免不必要的上下文切换并降低死锁风险。",
                RubricPoints =
                [
                    new("状态机", "编译器生成 IAsyncStateMachine（Release下为struct），通过 MoveNext 驱动", 1.5),
                    new("非线程阻塞", "await 释放当前线程，等待完成后由回调或线程池继续执行", 1.0),
                    new("ConfigureAwait", "控制是否捕获 SynchronizationContext；ASP.NET Core 已无默认同步上下文，但类库仍推荐", 1.5)
                ],
                Pitfalls = ["误以为 async/await 会自动创建新线程", "在同步代码中 .Result/.Wait() 引发死锁"],
                FollowUps = ["ValueTask 相比 Task 解决什么问题？什么时候不该用 ValueTask？"],
                CodeSnippet = "public async Task<string> FetchAsync(CancellationToken ct)\n{\n    var data = await httpClient.GetStringAsync(url, ct).ConfigureAwait(false);\n    return data.Trim();\n}"
            }, 3, now),
            CreateItem(csharpDeck, "CLR 垃圾回收三代模型与 LOH", ["csharp", "gc"], new RubricQaPayload
            {
                Question = "简述 .NET CLR GC 的分代模型、LOH（大对象堆）特点及触发条件。",
                AnswerSummary = "分 Gen0/Gen1/Gen2 三代，基于绝大多数对象朝生夕死的弱分代假设。>=85000 字节的对象直接进入 LOH（归属 Gen2），默认不压缩以减少拷贝开销。常见触发源：Gen0 分配满、内存压力或显式 GC.Collect。",
                RubricPoints =
                [
                    new("三代模型", "Gen0(短命新对象) -> Gen1(缓冲) -> Gen2(长寿对象)", 1.5),
                    new("LOH 阈值与策略", ">=85KB 进入 LOH，默认仅标记清除不压缩，易产生碎片", 1.5),
                    new("STW 与后台GC", "工作站/服务器GC模式，Gen2 可使用 Background GC 减少停顿", 1.0)
                ],
                Pitfalls = ["频繁创建大数组导致 Gen2 GC 飙升，应考虑 ArrayPool<T>.Shared"],
                FollowUps = ["IDisposable 与 Finalizer（析构函数）有何区别？"]
            }, 3, now),
            CreateItem(csharpDeck, "ASP.NET Core DI 三种生命周期与 Captive Dependency", ["dotnet", "di"], new RubricQaPayload
            {
                Question = "ASP.NET Core 依赖注入的三种生命周期是什么？什么是 Captive Dependency（捕获依赖）？",
                AnswerSummary = "Transient（每次请求解析都新建）、Scoped（同一 HTTP 请求/作用域内单例）、Singleton（应用进程内单例）。Captive Dependency 是指生命周期更长的服务（如 Singleton）持有了生命周期更短的服务（如 Scoped），会导致状态泄漏或线程安全问题。",
                RubricPoints =
                [
                    new("三种生命周期", "准确说明 Transient / Scoped / Singleton 的实例范围", 1.5),
                    new("捕获依赖定义", "Singleton 注入 Scoped 会导致 Scoped 被永久囚禁在单例中", 1.5),
                    new("解决方案", "注入 IServiceScopeFactory 在需要时手动 CreateScope", 1.0)
                ],
                Pitfalls = ["在后台 HostedService 中直接构造函数注入 DbContext"],
                FollowUps = ["如何利用 IEnumerable<T> 实现策略/插件模式？"]
            }, 2, now),
            CreateItem(csharpDeck, "EF Core 变更追踪与 AsNoTracking / IQueryable 延迟执行", ["dotnet", "efcore"], new RubricQaPayload
            {
                Question = "EF Core 中 AsNoTracking() 有什么收益？IQueryable 和 IEnumerable 的核心区别是什么？",
                AnswerSummary = "AsNoTracking 跳过 Change Tracker 快照与身份映射，显著降低只读查询的内存与 CPU 开销。IQueryable 携带表达式树，由 EF Core 翻译成 SQL 在数据库端执行（延迟执行）；IEnumerable 在内存中执行 LINQ，易导致全表拉取。",
                RubricPoints =
                [
                    new("AsNoTracking", "免去快照追踪，适合只读接口与列表查询", 1.0),
                    new("延迟执行", "组合 Where/OrderBy 时不立即查库，在 ToList/First/foreach 时物化", 1.5),
                    new("表达式树", "IQueryable<T> 用 Expression 翻译 SQL；IEnumerable<T> 走内存委托", 1.5)
                ],
                Pitfalls = ["过早调用 .ToList() 再 Filter 导致大量无关数据进入内存"],
                FollowUps = ["什么是 N+1 查询问题？在 EF Core 中如何排查与优化？"]
            }, 3, now),

            // Algorithm (3)
            CreateItem(algoDeck, "二分查找左右边界模板", ["binary-search", "array"], new AlgorithmPayload
            {
                Name = "二分查找左右边界模板",
                Pattern = "二分查找 (Binary Search)",
                Difficulty = "Medium",
                CoreIdea = "使用闭区间 [left, right] 或左闭右开 [left, right)。求左边界时命中目标仍收缩 right = mid - 1，循环结束检查 left 越界与是否等于 target。",
                TimeComplexity = "O(log n)",
                SpaceComplexity = "O(1)",
                EdgeCases = ["数组为空", "目标值小于最小值或大于最大值导致越界", "mid 计算防溢出 left + (right - left) / 2"],
                Language = "csharp",
                TemplateCode = "int LowerBound(int[] nums, int target)\n{\n    int l = 0, r = nums.Length;\n    while (l < r)\n    {\n        int mid = l + (r - l) / 2;\n        if (nums[mid] >= target) r = mid;\n        else l = mid + 1;\n    }\n    return l;\n}"
            }, 3, now),
            CreateItem(algoDeck, "滑动窗口最长无重复子串", ["sliding-window", "string"], new AlgorithmPayload
            {
                Name = "无重复字符的最长子串",
                Pattern = "滑动窗口 (Sliding Window)",
                Difficulty = "Medium",
                CoreIdea = "右指针不断扩张并记录字符最新位置/频次；当出现重复字符时，左指针单调右移直至窗口内无重复，同时更新最大长度。",
                TimeComplexity = "O(n)",
                SpaceComplexity = "O(min(n, k))",
                EdgeCases = ["空字符串返回 0", "左指针不能回退（Math.Max(left, lastIdx + 1)）", "全相同字符"],
                Language = "csharp",
                TemplateCode = "int LengthOfLongestSubstring(string s)\n{\n    var last = new Dictionary<char, int>();\n    int left = 0, ans = 0;\n    for (int right = 0; right < s.Length; right++)\n    {\n        if (last.TryGetValue(s[right], out var idx))\n            left = Math.Max(left, idx + 1);\n        last[s[right]] = right;\n        ans = Math.Max(ans, right - left + 1);\n    }\n    return ans;\n}"
            }, 2, now),
            CreateItem(algoDeck, "单调栈求下一个更大元素", ["monotonic-stack", "array"], new AlgorithmPayload
            {
                Name = "每日温度 / 下一个更大元素",
                Pattern = "单调栈 (Monotonic Stack)",
                Difficulty = "Medium",
                CoreIdea = "维护一个存储下标的单调递减栈。遍历当前元素时，只要它大于栈顶下标对应的值，就不断弹出栈顶并结算答案，随后当前下标入栈。",
                TimeComplexity = "O(n)",
                SpaceComplexity = "O(n)",
                EdgeCases = ["栈内应存下标而非值以便算距离", "遍历结束仍留在栈内的元素答案为 0/-1", "相等元素是否弹出取决于严格大于还是大于等于"],
                Language = "csharp",
                TemplateCode = "int[] DailyTemperatures(int[] temps)\n{\n    var ans = new int[temps.Length];\n    var stack = new Stack<int>();\n    for (int i = 0; i < temps.Length; i++)\n    {\n        while (stack.Count > 0 && temps[i] > temps[stack.Peek()])\n        {\n            var prev = stack.Pop();\n            ans[prev] = i - prev;\n        }\n        stack.Push(i);\n    }\n    return ans;\n}"
            }, 3, now)
        };

        db.KnowledgeItems.AddRange(items);

        foreach (var item in items)
        {
            var initial = FsrsScheduler.CreateInitial(now);
            db.MemoryStates.Add(new MemoryState
            {
                ItemId = item.Id,
                State = initial.State,
                Stability = initial.Stability,
                Difficulty = initial.Difficulty,
                ElapsedDays = initial.ElapsedDays,
                ScheduledDays = initial.ScheduledDays,
                Reps = initial.Reps,
                Lapses = initial.Lapses,
                LastReviewAt = initial.LastReviewAt,
                DueAt = initial.DueAt
            });
        }

        await db.SaveChangesAsync(ct);
    }

    private static KnowledgeItem CreateItem(
        Deck deck, string title, string[] tags, object payload, int difficultyHint, DateTimeOffset now)
    {
        return new KnowledgeItem
        {
            Id = Guid.NewGuid().ToString("N"),
            DeckId = deck.Id,
            ModuleType = deck.ModuleType,
            Title = title,
            TagsJson = JsonSerializer.Serialize(tags, JsonOpts),
            PayloadJson = JsonSerializer.Serialize(payload, JsonOpts),
            DifficultyHint = difficultyHint,
            SourceRef = "seed",
            CreatedAt = now,
            UpdatedAt = now
        };
    }
}
