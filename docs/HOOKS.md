# HOOKS · 游戏 Hook 全集与挂载覆盖

**数据源**：游戏自带的 `sts2.xml`（XML 文档注释），不是反编译，也不依赖 SDK 或运行游戏。
**生成方式**：`node tools/dump-hooks.mjs`（下面的生成区块由脚本重写，不要手改）。

这份清单存在的唯一理由：回答「某个字段到底有没有 hook 能采到」。
在此之前，`docs/DATA-AUDIT.md`（72.1% 归因失败）与 `docs/PROBE-GAPS.md`（8 类"离线定不了"）
全都卡在同一个未知上——**游戏到底提供哪些 Hook**。现在它变成查表。

---

## 1. 生成区块（脚本维护）

<!-- BEGIN GENERATED: hooks -->

<!-- 本区块由 `node tools/dump-hooks.mjs` 生成，不要手改。 -->

- Hook 方法总数：**154**（按方法名去重，含重载的签名合并显示）
- Recorder 已挂：**17**（占 11.0%）
- Probe 已观察：**12**（占 7.8%）
- 分类分布：战斗 66 · 卡牌 26 · 其它 15 · 奖励 12 · 休息处 8 · 商店 7 · 地图 7 · 药水 6 · 事件 5 · 幕/层 2
- Hook 之外的挂载：`NEventRoom.BeforeOptionChosen`
- Recorder 里有、Hook 里没有的名字：无
- Probe 里有、Hook 里没有的名字：无

| 方法 | 参数签名 | 分类 | Recorder | Probe |
|---|---|---|---|---|
| **幕/层** | | | | |
| `AfterActEntered` | `(IRunState)` | 幕/层 | ✅ | — |
| **其它** | | | | |
| `AfterArrowDislodged` | `(ICombatState, ImpaledPower, ArrowSlot, PlayerChoiceContext, CardModel)` | 其它 | — | — |
| `AfterArrowImpaled` | `(ICombatState, ImpaledPower, ArrowSlot, PlayerChoiceContext, CardModel)` | 其它 | — | — |
| `AfterArrowShot` | `(ICombatState, Player, ArrowSlot, PlayerChoiceContext, CardModel)` | 其它 | — | — |
| **战斗** | | | | |
| `AfterAttack` | `(ICombatState, PlayerChoiceContext, AttackCommand)` | 战斗 | — | — |
| **其它** | | | | |
| `AfterAutoPostPlayPhaseEntered` | `(HookPlayerChoiceContext, ICombatState, Player)` | 其它 | — | — |
| `AfterAutoPrePlayPhaseEntered` | `(HookPlayerChoiceContext, ICombatState, Player)` | 其它 | — | — |
| **战斗** | | | | |
| `AfterBlockBroken` | `(ICombatState, PlayerChoiceContext, Creature, Creature)` | 战斗 | — | — |
| `AfterBlockCleared` | `(ICombatState, Creature)` | 战斗 | — | — |
| `AfterBlockGained` | `(ICombatState, Creature, Decimal, ValueProp, CardModel)` | 战斗 | — | — |
| **卡牌** | | | | |
| `AfterCardChangedPiles` | `(IRunState, ICombatState, CardModel, PileType, AbstractModel)` | 卡牌 | — | — |
| `AfterCardDiscarded` | `(ICombatState, PlayerChoiceContext, CardModel)` | 卡牌 | — | — |
| `AfterCardDrawn` | `(ICombatState, PlayerChoiceContext, CardModel, Boolean)` | 卡牌 | — | — |
| `AfterCardEnteredCombat` | `(ICombatState, CardModel)` | 卡牌 | — | — |
| `AfterCardExhausted` | `(ICombatState, PlayerChoiceContext, CardModel, Boolean)` | 卡牌 | — | — |
| `AfterCardGeneratedForCombat` | `(ICombatState, CardModel, Player)` | 卡牌 | — | — |
| `AfterCardPlayed` | `(ICombatState, PlayerChoiceContext, CardPlay)` | 卡牌 | — | — |
| **战斗** | | | | |
| `AfterCombatEnd` | `(IRunState, ICombatState, CombatRoom)` | 战斗 | — | — |
| `AfterCombatVictory` | `(IRunState, ICombatState, CombatRoom)` | 战斗 | — | — |
| `AfterCreatureAddedToCombat` | `(ICombatState, Creature)` | 战斗 | — | — |
| **其它** | | | | |
| `AfterCurrentHpChanged` | `(IRunState, ICombatState, Creature, Decimal)` | 其它 | — | — |
| **战斗** | | | | |
| `AfterDamageGiven` | `(PlayerChoiceContext, ICombatState, Creature, DamageResult, ValueProp, Creature, CardModel)` | 战斗 | — | — |
| `AfterDamageReceived` | `(PlayerChoiceContext, IRunState, ICombatState, Creature, DamageResult, ValueProp, Creature, CardModel)` | 战斗 | — | — |
| `AfterDeath` | `(IRunState, ICombatState, Creature, CardModel, Boolean, Single)` | 战斗 | — | — |
| `AfterDiedToDoom` | `(ICombatState, IReadOnlyList<Creature>)` | 战斗 | — | — |
| `AfterEnergyReset` | `(ICombatState, Player)` | 战斗 | — | — |
| `AfterEnergySpent` | `(ICombatState, CardModel, Int32)` | 战斗 | — | — |
| **卡牌** | | | | |
| `AfterFlush` | `(ICombatState, Player, PlayerChoiceContext, IReadOnlyCollection<CardModel>, IReadOnlyCollection<CardModel>)` | 卡牌 | — | — |
| `AfterForge` | `(ICombatState, Decimal, Player, AbstractModel)` | 卡牌 | — | — |
| **其它** | | | | |
| `AfterGoldGained` | `(IRunState, Player)` | 其它 | — | — |
| **卡牌** | | | | |
| `AfterHandEmptied` | `(ICombatState, PlayerChoiceContext, Player)` | 卡牌 | — | — |
| **商店** | | | | |
| `AfterItemPurchased` | `(IRunState, Player, MerchantEntry, Int32)` | 商店 | ✅ | ✅ |
| **地图** | | | | |
| `AfterMapGenerated` | `(IRunState, ActMap, Int32)` | 地图 | ✅ | — |
| **战斗** | | | | |
| `AfterModifyingBlockAmount` | `(ICombatState, Decimal, CardModel, CardPlay, IEnumerable<AbstractModel>)` | 战斗 | — | — |
| **卡牌** | | | | |
| `AfterModifyingCardPlayCount` | `(ICombatState, CardModel, IEnumerable<AbstractModel>)` | 卡牌 | — | — |
| **奖励** | | | | |
| `AfterModifyingCardRewardOptions` | `(IRunState, IEnumerable<AbstractModel>)` | 奖励 | ✅ | ✅ |
| **战斗** | | | | |
| `AfterModifyingDamageAmount` | `(IRunState, ICombatState, CardModel, IEnumerable<AbstractModel>)` | 战斗 | — | — |
| `AfterModifyingEnergyGain` | `(ICombatState, IEnumerable<AbstractModel>)` | 战斗 | — | — |
| **其它** | | | | |
| `AfterModifyingGoldGained` | `(IRunState, ICombatState, IEnumerable<AbstractModel>, Player, Decimal)` | 其它 | — | — |
| **卡牌** | | | | |
| `AfterModifyingHandDraw` | `(ICombatState, IEnumerable<AbstractModel>)` | 卡牌 | — | — |
| **战斗** | | | | |
| `AfterModifyingHpLostAfterOsty` | `(IRunState, ICombatState, IEnumerable<AbstractModel>)` | 战斗 | — | — |
| `AfterModifyingHpLostBeforeOsty` | `(IRunState, ICombatState, IEnumerable<AbstractModel>)` | 战斗 | — | — |
| `AfterModifyingOrbPassiveTriggerCount` | `(ICombatState, OrbModel, IEnumerable<AbstractModel>)` | 战斗 | — | — |
| `AfterModifyingPowerAmountGiven` | `(ICombatState, IEnumerable<AbstractModel>, PowerModel)` | 战斗 | — | — |
| `AfterModifyingPowerAmountReceived` | `(ICombatState, IEnumerable<AbstractModel>, PowerModel)` | 战斗 | — | — |
| **奖励** | | | | |
| `AfterModifyingRewards` | `(IRunState, IEnumerable<AbstractModel>)` | 奖励 | — | — |
| **战斗** | | | | |
| `AfterOrbChanneled` | `(ICombatState, PlayerChoiceContext, Player, OrbModel)` | 战斗 | — | — |
| `AfterOrbEvoked` | `(PlayerChoiceContext, ICombatState, OrbModel, IEnumerable<Creature>)` | 战斗 | — | — |
| `AfterOstyRevived` | `(ICombatState, Creature)` | 战斗 | — | — |
| `AfterPlayerTurnStart` | `(ICombatState, PlayerChoiceContext, Player)` | 战斗 | — | — |
| **药水** | | | | |
| `AfterPotionDiscarded` | `(IRunState, ICombatState, PotionModel)` | 药水 | ✅ | — |
| `AfterPotionProcured` | `(IRunState, ICombatState, PotionModel)` | 药水 | ✅ | — |
| `AfterPotionUsed` | `(IRunState, ICombatState, PotionModel, Creature)` | 药水 | ✅ | — |
| **战斗** | | | | |
| `AfterPowerAmountChanged` | `(ICombatState, PlayerChoiceContext, PowerModel, Decimal, Creature, CardModel)` | 战斗 | — | — |
| **事件** | | | | |
| `AfterPreventingBlockClear` | `(ICombatState, AbstractModel, Creature)` | 事件 | — | — |
| `AfterPreventingDeath` | `(IRunState, ICombatState, AbstractModel, Creature)` | 事件 | — | — |
| `AfterPreventingDraw` | `(ICombatState, AbstractModel)` | 事件 | — | — |
| **休息处** | | | | |
| `AfterRestSiteHeal` | `(IRunState, Player, Boolean)` | 休息处 | ✅ | — |
| `AfterRestSiteSmith` | `(IRunState, Player)` | 休息处 | ✅ | — |
| **奖励** | | | | |
| `AfterRewardTaken` | `(IRunState, Player, Reward)` | 奖励 | ✅ | ✅ |
| **其它** | | | | |
| `AfterRoomEntered` | `(IRunState, AbstractRoom)` | 其它 | ✅ | ✅ |
| **卡牌** | | | | |
| `AfterShuffle` | `(ICombatState, PlayerChoiceContext, Player)` | 卡牌 | — | — |
| **战斗** | | | | |
| `AfterSideTurnEnd` | `(ICombatState, CombatSide, IEnumerable<Creature>)` | 战斗 | — | — |
| `AfterSideTurnStart` | `(ICombatState, CombatSide, IReadOnlyList<Creature>)` | 战斗 | — | — |
| `AfterStarsGained` | `(ICombatState, Int32, Player)` | 战斗 | — | — |
| `AfterStarsSpent` | `(ICombatState, Int32, Player)` | 战斗 | — | — |
| `AfterSummon` | `(ICombatState, PlayerChoiceContext, Player, Decimal)` | 战斗 | — | — |
| `AfterTakingExtraTurn` | `(ICombatState, Player, AbstractModel)` | 战斗 | — | — |
| **幕/层** | | | | |
| `BeforeActEntered` | `(IRunState)` | 幕/层 | — | — |
| **战斗** | | | | |
| `BeforeAttack` | `(ICombatState, AttackCommand)` | 战斗 | — | — |
| `BeforeBlockGained` | `(ICombatState, Creature, Decimal, ValueProp, CardModel)` | 战斗 | — | — |
| **卡牌** | | | | |
| `BeforeCardAutoPlayed` | `(ICombatState, CardModel, Creature, AutoPlayType)` | 卡牌 | — | — |
| `BeforeCardPlayed` | `(ICombatState, CardPlay)` | 卡牌 | — | — |
| `BeforeCardRemoved` | `(IRunState, CardModel)` | 卡牌 | — | — |
| **奖励** | | | | |
| `BeforeCombatRewardOffered` | `(RewardsSet, IRunState, CombatRoom)` | 奖励 | ✅ | ✅ |
| **战斗** | | | | |
| `BeforeCombatStart` | `(IRunState, ICombatState)` | 战斗 | — | — |
| `BeforeDamageReceived` | `(PlayerChoiceContext, IRunState, ICombatState, Creature, Decimal, ValueProp, Creature, CardModel)` | 战斗 | — | — |
| `BeforeDeath` | `(IRunState, ICombatState, Creature)` | 战斗 | — | — |
| **卡牌** | | | | |
| `BeforeFlush` | `(ICombatState, Player)` | 卡牌 | — | — |
| `BeforeHandDraw` | `(ICombatState, Player, PlayerChoiceContext)` | 卡牌 | — | — |
| **药水** | | | | |
| `BeforePotionUsed` | `(IRunState, ICombatState, PotionModel, Creature)` | 药水 | — | — |
| **战斗** | | | | |
| `BeforePowerAmountChanged` | `(ICombatState, PowerModel, Decimal, Creature, Creature, CardModel)` | 战斗 | — | — |
| **其它** | | | | |
| `BeforeRoomEntered` | `(IRunState, AbstractRoom)` | 其它 | ✅ | ✅ |
| **战斗** | | | | |
| `BeforeSideTurnEnd` | `(ICombatState, CombatSide, IEnumerable<Creature>)` | 战斗 | — | — |
| `BeforeSideTurnStart` | `(ICombatState, CombatSide, IReadOnlyList<Creature>)` | 战斗 | — | — |
| `IterateCombatHookListeners` | `(ICombatState)` | 战斗 | — | — |
| `ModifyAttackHitCount` | `(ICombatState, AttackCommand, Int32)` | 战斗 | — | — |
| `ModifyBlock` | `(ICombatState, Creature, Decimal, ValueProp, CardModel, CardPlay, IEnumerable<AbstractModel>@)` | 战斗 | — | — |
| **卡牌** | | | | |
| `ModifyCardBeingAddedToDeck` | `(IRunState, CardModel, List<AbstractModel>@)` | 卡牌 | — | — |
| `ModifyCardPlayCount` | `(ICombatState, CardModel, Int32, Creature, List<AbstractModel>@)` | 卡牌 | — | — |
| `ModifyCardPlayResultLocation` | `(ICombatState, CardModel, Boolean, ResourceInfo, CardLocation, IEnumerable<AbstractModel>@)` | 卡牌 | — | — |
| **奖励** | | | | |
| `ModifyCardRewardAlternatives` | `(IRunState, Player, CardReward, List<CardRewardAlternative>)` | 奖励 | ✅ | ✅ |
| `ModifyCardRewardCreationOptions` | `(IRunState, Player, CardCreationOptions)` | 奖励 | — | — |
| `ModifyCardRewardUpgradeOdds` | `(IRunState, Player, CardModel, Decimal)` | 奖励 | — | — |
| **战斗** | | | | |
| `ModifyDamage` | `(IRunState, ICombatState, Creature, Creature, Decimal, ValueProp, CardModel, CardPlay, ModifyDamageHookType, CardPreviewMode, IEnumerable<AbstractModel>@)` | 战斗 | — | — |
| `ModifyEnergyCostInCombat` | `(ICombatState, CardModel, Decimal)` | 战斗 | — | — |
| `ModifyEnergyGain` | `(ICombatState, Player, Decimal, IEnumerable<AbstractModel>@)` | 战斗 | — | — |
| **休息处** | | | | |
| `ModifyExtraRestSiteHealText` | `(IRunState, Player, IReadOnlyList<LocString>)` | 休息处 | — | — |
| `ModifyExtraRestSiteMendText` | `(IRunState, Player, IReadOnlyList<LocString>)` | 休息处 | — | — |
| **地图** | | | | |
| `ModifyGeneratedMap` | `(IRunState, ActMap, Int32)` | 地图 | — | — |
| `ModifyGeneratedMapLate` | `(IRunState, ActMap, Int32)` | 地图 | — | — |
| **其它** | | | | |
| `ModifyGoldGained` | `(IRunState, ICombatState, Decimal, Player, IEnumerable<AbstractModel>@)` | 其它 | — | — |
| **卡牌** | | | | |
| `ModifyHandDraw` | `(ICombatState, Player, Decimal, IEnumerable<AbstractModel>@)` | 卡牌 | — | — |
| **其它** | | | | |
| `ModifyHpLost` | `(IRunState, ICombatState, Creature, Decimal, ValueProp, Creature, CardModel, HpLossHookPhase, IEnumerable<AbstractModel>@)` | 其它 | — | — |
| **战斗** | | | | |
| `ModifyKeywordsInCombat` | `(ICombatState, CardModel, ISet<CardKeyword>)` | 战斗 | — | — |
| `ModifyMaxEnergy` | `(ICombatState, Player, Decimal)` | 战斗 | — | — |
| **商店** | | | | |
| `ModifyMerchantCardCreationResults` | `(IRunState, Player, List<CardCreationResult>)` | 商店 | — | — |
| `ModifyMerchantCardPool` | `(IRunState, Player, IEnumerable<CardModel>)` | 商店 | — | — |
| `ModifyMerchantCardRarity` | `(IRunState, Player, CardRarity)` | 商店 | — | — |
| `ModifyMerchantPrice` | `(IRunState, Player, MerchantEntry, Decimal)` | 商店 | ✅ | ✅ |
| **事件** | | | | |
| `ModifyNextEvent` | `(IRunState, EventModel)` | 事件 | — | — |
| **地图** | | | | |
| `ModifyOddsIncreaseForUnrolledRoomType` | `(IRunState, RoomType, Single)` | 地图 | — | — |
| **战斗** | | | | |
| `ModifyOrbPassiveTriggerCount` | `(ICombatState, OrbModel, Int32, List<AbstractModel>@)` | 战斗 | — | — |
| `ModifyOrbValue` | `(ICombatState, OrbModel, Decimal)` | 战斗 | — | — |
| `ModifyPowerAmountGiven` | `(ICombatState, PowerModel, Creature, Decimal, Creature, CardModel, IEnumerable<AbstractModel>@)` | 战斗 | — | — |
| `ModifyPowerAmountReceived` | `(ICombatState, PowerModel, Creature, Decimal, Creature, IEnumerable<AbstractModel>@)` | 战斗 | — | — |
| `ModifyPreBlockDamageTarget` | `(ICombatState, Creature, Decimal, ValueProp, Creature)` | 战斗 | — | — |
| **休息处** | | | | |
| `ModifyRestSiteHealAmount` | `(IRunState, Creature, Decimal)` | 休息处 | — | — |
| `ModifyRestSiteHealRewards` | `(IRunState, Player, List<Reward>, Boolean)` | 休息处 | — | ✅ |
| `ModifyRestSiteOptions` | `(IRunState, Player, ICollection<RestSiteOption>)` | 休息处 | ✅ | — |
| **奖励** | | | | |
| `ModifyRewards` | `(IRunState, Player, List<Reward>, AbstractRoom)` | 奖励 | — | ✅ |
| **卡牌** | | | | |
| `ModifyShuffleOrder` | `(ICombatState, Player, List<CardModel>, Boolean)` | 卡牌 | — | — |
| **战斗** | | | | |
| `ModifyStarCost` | `(ICombatState, CardModel, Decimal)` | 战斗 | — | — |
| `ModifySummonAmount` | `(ICombatState, Player, Decimal, AbstractModel)` | 战斗 | — | — |
| `ModifyUnblockedDamageTarget` | `(ICombatState, Creature, Decimal, ValueProp, Creature)` | 战斗 | — | — |
| **地图** | | | | |
| `ModifyUnknownMapPointRoomTypes` | `(IRunState, IReadOnlySet<RoomType>)` | 地图 | — | — |
| **卡牌** | | | | |
| `ShouldAddToDeck` | `(IRunState, CardModel, AbstractModel@)` | 卡牌 | — | — |
| **其它** | | | | |
| `ShouldAfflict` | `(ICombatState, CardModel, AfflictionModel)` | 其它 | — | — |
| **事件** | | | | |
| `ShouldAllowAncient` | `(IRunState, Player, AncientEventModel)` | 事件 | — | — |
| **地图** | | | | |
| `ShouldAllowFreeTravel` | `(IRunState)` | 地图 | — | — |
| **战斗** | | | | |
| `ShouldAllowHitting` | `(ICombatState, Creature)` | 战斗 | — | — |
| **商店** | | | | |
| `ShouldAllowMerchantCardRemoval` | `(IRunState, Player)` | 商店 | — | ✅ |
| **奖励** | | | | |
| `ShouldAllowSelectingMoreCardRewards` | `(IRunState, Player, CardReward)` | 奖励 | — | — |
| **战斗** | | | | |
| `ShouldAllowTargeting` | `(ICombatState, Creature, AbstractModel@)` | 战斗 | — | — |
| `ShouldClearBlock` | `(ICombatState, Creature, AbstractModel@)` | 战斗 | — | — |
| `ShouldCreatureBeRemovedFromCombatAfterDeath` | `(ICombatState, Creature)` | 战斗 | — | — |
| `ShouldDie` | `(IRunState, ICombatState, Creature, AbstractModel@)` | 战斗 | — | — |
| **休息处** | | | | |
| `ShouldDisableRemainingRestSiteOptions` | `(IRunState, Player)` | 休息处 | — | — |
| **卡牌** | | | | |
| `ShouldDraw` | `(ICombatState, Player, Boolean, AbstractModel@)` | 卡牌 | — | — |
| **其它** | | | | |
| `ShouldEtherealTrigger` | `(ICombatState, CardModel)` | 其它 | — | — |
| **卡牌** | | | | |
| `ShouldFlush` | `(ICombatState, Player)` | 卡牌 | — | — |
| **药水** | | | | |
| `ShouldForcePotionReward` | `(IRunState, Player, RoomType)` | 药水 | — | — |
| **战斗** | | | | |
| `ShouldGainStars` | `(ICombatState, Decimal, Player)` | 战斗 | — | — |
| **奖励** | | | | |
| `ShouldGenerateTreasure` | `(IRunState, Player)` | 奖励 | — | — |
| **战斗** | | | | |
| `ShouldPayExcessEnergyCostWithStars` | `(ICombatState, Player)` | 战斗 | — | — |
| **其它** | | | | |
| `ShouldPlay` | `(ICombatState, CardModel, AbstractModel@, AutoPlayType)` | 其它 | — | — |
| **战斗** | | | | |
| `ShouldPlayerResetEnergy` | `(ICombatState, Player)` | 战斗 | — | — |
| **地图** | | | | |
| `ShouldProceedToNextMapPoint` | `(IRunState)` | 地图 | — | — |
| **药水** | | | | |
| `ShouldProcurePotion` | `(IRunState, ICombatState, PotionModel, Player)` | 药水 | — | — |
| **商店** | | | | |
| `ShouldRefillMerchantEntry` | `(IRunState, MerchantEntry, Player)` | 商店 | — | — |
| **战斗** | | | | |
| `ShouldStopCombatFromEnding` | `(ICombatState)` | 战斗 | — | — |
| `ShouldTakeExtraTurn` | `(ICombatState, Player, AbstractModel@)` | 战斗 | — | — |
| **奖励** | | | | |
| `TryModifyCardRewardOptions` | `(IRunState, Player, List<CardCreationResult>, CardCreationOptions, List<AbstractModel>@)` | 奖励 | ✅ | ✅ |
| `TryReplaceDefaultRoomRewards` | `(IRunState, Player, List<Reward>, AbstractRoom)` | 奖励 | — | — |
| `BeforeOptionChosen` *(NEventRoom)* | — | 事件 | ✅ 特殊 | — |

<!-- END GENERATED: hooks -->

---

## 2. 直接回答 `PROBE-GAPS.md` 里"离线定不了"的那几个问题

| 问题 | 答案 | 依据 |
|---|---|---|
| **Boss 遗物选择能不能挂 hook？** | **不能。** 154 个 Hook 名字里没有一个含 `Relic`。 | 分类「遗物」在生成表里**一个条目都没有** |
| **地图选路能不能采到？** | **能。** 有 `ShouldProceedToNextMapPoint`（决策前）+ `AfterMapGenerated` / `ModifyGeneratedMap` / `ModifyGeneratedMapLate`（地图生成）。 | 生成表「地图」分类 |
| **三选一的三张牌在哪拿？** | **有三个粒度**：`ModifyCardRewardCreationOptions`（创建时给候选池）、`TryModifyCardRewardOptions`、`ModifyCardRewardAlternatives`（逐项改）。 | 生成表「卡牌/奖励」分类 |
| **事件选项有没有 hook？** | **没有。** `ModifyNextEvent` 是"下一个事件是什么"，不是"这个事件的选项"。所以 `Recorder.PollEventOptions` 的轮询是**唯一可行路径**，不是偷懒。 | 生成表「事件」分类只有 `ModifyNextEvent`、`ShouldAllowAncient` |
| **休息处 / 商店 / 药水齐不齐？** | **齐。** 休息处 8 个、商店 7 个、药水 6 个（含 `BeforePotionUsed` / `ShouldProcurePotion` / `ShouldForcePotionReward`）。 | 生成表对应分类 |

---

## 3. 三条会影响架构设计的结论

### 结论 A · 遗物与 Boss 遗物没有 hook，只能靠差分反推

`Recorder.TrackRelics` 用「进层时的遗物列表 vs 下次进层的列表」做 diff 来推断获得了什么，
注释写的是 "that hook path is not exposed"。**现在这句话被证实了**：不是没找到，是不存在。

后果：
- 遗物**获得**可以反推，但遗物的**候选**（三选一里另外两个）在原理上拿不到。
- Boss 遗物选择同理。
- 所以 `docs/DATA-AUDIT.md` 的 `R1-fake`（56 条）与 `R3-attribution` 里 `relic` 那 57 条，
  **不是采集 bug，是 Hook 能力的边界**。要补就得换手段（读存档 / 读房间模型的奖励对象）。

### 结论 B · 唯一"选择已发生"的回调只覆盖事件房

`BeforeOptionChosen` 不在 `Hook` 上，而在 `MegaCrit.Sts2.Core.Nodes.Rooms.NEventRoom` 上。
`Recorder.TryPatchOptionChosen` 是**刻意**去 `NEventRoom` 上找它的。

这意味着：

| 决策类型 | 有没有"选中项"回调 |
|---|---|
| 事件房 | ✅ `NEventRoom.BeforeOptionChosen` |
| 休息处 | ❌ |
| 商店购买 | ⚠️ 只有 `AfterItemPurchased`（买了什么，不含候选与被放弃的） |
| 卡牌三选一 | ❌（只有 `AfterRewardTaken`，给的是奖励对象不是选中卡 id） |
| 遗物 | ❌ |

→ **这就是 `R3-attribution` 72.1% 失败的结构性原因**：不是记录写错了，
是有四类决策根本没有"选中项"信号源。修它只能靠"在决策前后各拍一次状态再比"，
不能靠等回调。

### 结论 C · 挂载率 11%，但缺的不全是该挂的

Recorder 只挂了 154 个里的 17 个。但**不能**因此就说"该全挂"：
绝大多数是战斗内的伤害/能量/能力回调，对"记录抉择"没有价值。
真正值得评估的是这 6 类（共 30 个左右）：奖励、商店、休息处、药水、地图、幕/层。

**不建议**把 `Hook` 全挂：`Probe` 的历史教训是遍历对象图会崩客户端（`Probe.cs:12-14`），
挂得越多、暴露给异常路径的面越大。原则应是**按 schema 字段倒推需要哪个 hook**，
而不是"能挂就挂"。

---

## 4. 与其它文档的关系

| 文档 | 关系 |
|---|---|
| `docs/SNAPSHOT-SCHEMA.md` | 字段契约；本文件的每条 hook 都是为了给其中某个字段供料 |
| `docs/PROBE-GAPS.md` | 逐字段的采集缺口；本文件回答其中"离线定不了"的部分 |
| `docs/DATA-AUDIT.md` | 数据体检结论；本文件解释其中 R1-fake 与 R3-relic 是能力边界而非 bug |

---

## 5. 复现

```bash
node tools/dump-hooks.mjs                 # 重写本文生成区块
node tools/dump-hooks.mjs --json          # 机器可读
node tools/dump-hooks.mjs --xml <path>    # 指定 sts2.xml（游戏更新后换路径）
```

`sts2.xml` 随游戏更新而变化，所以这份清单**不是一次性结论**：
游戏大版本更新后重跑一次，`Recorder` 里失效的名字会立刻显形（脚本会打印"Recorder 里有、Hook 里没有的名字"）。
