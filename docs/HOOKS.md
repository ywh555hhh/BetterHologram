# HOOKS · 游戏 Hook 全集与挂载覆盖

**数据源**（两条，脚本自动选）：

1. **默认：`dotnet` 反射 `sts2.dll`** —— 拿到名字 / **返回类型** / 参数类型 / 所在类。
   反射工程建在**系统临时目录**，不在仓库内；`tools/` 下若有 `.cs` 会被 mod 的默认 glob 编进 mod，所以绝不能放仓库里。
2. **降级：解析 `sts2.xml`**（只有名字与参数，**没有返回类型**）—— `dotnet` 不可用时自动走这条。

**生成方式**：`node tools/dump-hooks.mjs`（下面的生成区块由脚本重写，不要手改）。

这份清单存在的唯一理由：回答「某个字段到底有没有 hook 能采到」。
在此之前，`docs/DATA-AUDIT.md`（72.1% 归因失败）与 `docs/PROBE-GAPS.md`（8 类"离线定不了"）
全都卡在同一个未知上——**游戏到底提供哪些 Hook**。现在它变成查表。

---

## 1. 生成区块（脚本维护）

<!-- BEGIN GENERATED: hooks -->

<!-- 本区块由 `node tools/dump-hooks.mjs` 生成，不要手改。 -->

- 数据源：**dotnet 反射 `D:\steam_prog\steamapps\common\Slay the Spire 2\data_sts2_windows_x86_64\sts2.dll`**
- Hook 方法名：**158**（重载合并为一行；含 Hook 之外单独挂载的 1 个）
- Recorder 已挂：**17** 个在 Hook 上 ＋ **1** 个单独挂载（不在 Hook 类上）
- Probe 已观察：**12**
- 分类分布：战斗 68 · 卡牌 26 · 其它 17 · 奖励 12 · 休息处 8 · 商店 7 · 地图 7 · 药水 6 · 事件 5 · 幕/层 2

### 三方对照：名字对不上的地方

- Recorder 里有、Hook 与 NEventRoom 都没有：**无**
- Probe 里有、Hook 与 NEventRoom 都没有：**无**
- 单独挂载（不在 Hook 类上）：`BeforeOptionChosen`
- Hook 有、Recorder 未挂：**139** 个（绝大多数是战斗内的伤害/能量回调，对"记录抉择"无价值）

| 方法 | 返回 | 参数签名 | 所在类 | 分类 | Recorder | Probe |
|---|---|---|---|---|---|---|
| **幕/层** | | | | | | |
| `AfterActEntered` | Task | (IRunState) | Hook | 幕/层 | ✅ | — |
| **其它** | | | | | | |
| `AfterArrowDislodged` | Task | (ICombatState, ImpaledPower, ArrowSlot, PlayerChoiceContext, CardModel) | Hook | 其它 | — | — |
| `AfterArrowImpaled` | Task | (ICombatState, ImpaledPower, ArrowSlot, PlayerChoiceContext, CardModel) | Hook | 其它 | — | — |
| `AfterArrowShot` | Task | (ICombatState, Player, ArrowSlot, PlayerChoiceContext, CardModel) | Hook | 其它 | — | — |
| **战斗** | | | | | | |
| `AfterAttack` | Task | (ICombatState, PlayerChoiceContext, AttackCommand) | Hook | 战斗 | — | — |
| **其它** | | | | | | |
| `AfterAutoPostPlayPhaseEntered` | Task | (HookPlayerChoiceContext, ICombatState, Player) | Hook | 其它 | — | — |
| `AfterAutoPrePlayPhaseEntered` | Task | (HookPlayerChoiceContext, ICombatState, Player) | Hook | 其它 | — | — |
| **战斗** | | | | | | |
| `AfterBlockBroken` | Task | (ICombatState, PlayerChoiceContext, Creature, Creature) | Hook | 战斗 | — | — |
| `AfterBlockCleared` | Task | (ICombatState, Creature) | Hook | 战斗 | — | — |
| `AfterBlockGained` | Task | (ICombatState, Creature, Decimal, ValueProp, CardModel) | Hook | 战斗 | — | — |
| **卡牌** | | | | | | |
| `AfterCardChangedPiles` | Task | (IRunState, ICombatState, CardModel, PileType, AbstractModel) | Hook | 卡牌 | — | — |
| `AfterCardDiscarded` | Task | (ICombatState, PlayerChoiceContext, CardModel) | Hook | 卡牌 | — | — |
| `AfterCardDrawn` | Task | (ICombatState, PlayerChoiceContext, CardModel, Boolean) | Hook | 卡牌 | — | — |
| `AfterCardEnteredCombat` | Task | (ICombatState, CardModel) | Hook | 卡牌 | — | — |
| `AfterCardExhausted` | Task | (ICombatState, PlayerChoiceContext, CardModel, Boolean) | Hook | 卡牌 | — | — |
| `AfterCardGeneratedForCombat` | Task | (ICombatState, CardModel, Player) | Hook | 卡牌 | — | — |
| `AfterCardPlayed` | Task | (ICombatState, PlayerChoiceContext, CardPlay) | Hook | 卡牌 | — | — |
| **战斗** | | | | | | |
| `AfterCombatEnd` | Task | (IRunState, ICombatState, CombatRoom) | Hook | 战斗 | — | — |
| `AfterCombatVictory` | Task | (IRunState, ICombatState, CombatRoom) | Hook | 战斗 | — | — |
| `AfterCreatureAddedToCombat` | Task | (ICombatState, Creature) | Hook | 战斗 | — | — |
| **其它** | | | | | | |
| `AfterCurrentHpChanged` | Task | (IRunState, ICombatState, Creature, Decimal) | Hook | 其它 | — | — |
| **战斗** | | | | | | |
| `AfterDamageGiven` | Task | (PlayerChoiceContext, ICombatState, Creature, DamageResult, ValueProp, Creature, CardModel) | Hook | 战斗 | — | — |
| `AfterDamageReceived` | Task | (PlayerChoiceContext, IRunState, ICombatState, Creature, DamageResult, ValueProp, Creature, CardModel) | Hook | 战斗 | — | — |
| `AfterDeath` | Task | (IRunState, ICombatState, Creature, CardModel, Boolean, Single) | Hook | 战斗 | — | — |
| `AfterDiedToDoom` | Task | (ICombatState, IReadOnlyList<>) | Hook | 战斗 | — | — |
| `AfterEnergyReset` | Task | (ICombatState, Player) | Hook | 战斗 | — | — |
| `AfterEnergySpent` | Task | (ICombatState, CardModel, Int32) | Hook | 战斗 | — | — |
| **卡牌** | | | | | | |
| `AfterFlush` | Task | (ICombatState, Player, PlayerChoiceContext, IReadOnlyCollection<>, IReadOnlyCollection<>) | Hook | 卡牌 | — | — |
| `AfterForge` | Task | (ICombatState, Decimal, Player, AbstractModel) | Hook | 卡牌 | — | — |
| **其它** | | | | | | |
| `AfterGoldGained` | Task | (IRunState, Player) | Hook | 其它 | — | — |
| **卡牌** | | | | | | |
| `AfterHandEmptied` | Task | (ICombatState, PlayerChoiceContext, Player) | Hook | 卡牌 | — | — |
| **商店** | | | | | | |
| `AfterItemPurchased` | Task | (IRunState, Player, MerchantEntry, Int32) | Hook | 商店 | ✅ | ✅ |
| **地图** | | | | | | |
| `AfterMapGenerated` | Task | (IRunState, ActMap, Int32) | Hook | 地图 | ✅ | — |
| **战斗** | | | | | | |
| `AfterModifyingBlockAmount` | Task | (ICombatState, Decimal, CardModel, CardPlay, IEnumerable<>) | Hook | 战斗 | — | — |
| **卡牌** | | | | | | |
| `AfterModifyingCardPlayCount` | Task | (ICombatState, CardModel, IEnumerable<>) | Hook | 卡牌 | — | — |
| **奖励** | | | | | | |
| `AfterModifyingCardRewardOptions` | Task | (IRunState, IEnumerable<>) | Hook | 奖励 | ✅ | ✅ |
| **战斗** | | | | | | |
| `AfterModifyingDamageAmount` | Task | (IRunState, ICombatState, CardModel, IEnumerable<>) | Hook | 战斗 | — | — |
| `AfterModifyingEnergyGain` | Task | (ICombatState, IEnumerable<>) | Hook | 战斗 | — | — |
| **其它** | | | | | | |
| `AfterModifyingGoldGained` | Task | (IRunState, ICombatState, IEnumerable<>, Player, Decimal) | Hook | 其它 | — | — |
| **卡牌** | | | | | | |
| `AfterModifyingHandDraw` | Task | (ICombatState, IEnumerable<>) | Hook | 卡牌 | — | — |
| **战斗** | | | | | | |
| `AfterModifyingHpLostAfterOsty` | Task | (IRunState, ICombatState, IEnumerable<>) | Hook | 战斗 | — | — |
| `AfterModifyingHpLostBeforeOsty` | Task | (IRunState, ICombatState, IEnumerable<>) | Hook | 战斗 | — | — |
| `AfterModifyingOrbPassiveTriggerCount` | Task | (ICombatState, OrbModel, IEnumerable<>) | Hook | 战斗 | — | — |
| `AfterModifyingPowerAmountGiven` | Task | (ICombatState, IEnumerable<>, PowerModel) | Hook | 战斗 | — | — |
| `AfterModifyingPowerAmountReceived` | Task | (ICombatState, IEnumerable<>, PowerModel) | Hook | 战斗 | — | — |
| **奖励** | | | | | | |
| `AfterModifyingRewards` | Task | (IRunState, IEnumerable<>) | Hook | 奖励 | — | — |
| **战斗** | | | | | | |
| `AfterOrbChanneled` | Task | (ICombatState, PlayerChoiceContext, Player, OrbModel) | Hook | 战斗 | — | — |
| `AfterOrbEvoked` | Task | (PlayerChoiceContext, ICombatState, OrbModel, IEnumerable<>) | Hook | 战斗 | — | — |
| `AfterOstyRevived` | Task | (ICombatState, Creature) | Hook | 战斗 | — | — |
| `AfterPlayerTurnStart` | Task | (ICombatState, PlayerChoiceContext, Player) | Hook | 战斗 | — | — |
| **药水** | | | | | | |
| `AfterPotionDiscarded` | Task | (IRunState, ICombatState, PotionModel) | Hook | 药水 | ✅ | — |
| `AfterPotionProcured` | Task | (IRunState, ICombatState, PotionModel) | Hook | 药水 | ✅ | — |
| `AfterPotionUsed` | Task | (IRunState, ICombatState, PotionModel, Creature) | Hook | 药水 | ✅ | — |
| **战斗** | | | | | | |
| `AfterPowerAmountChanged` | Task | (ICombatState, PlayerChoiceContext, PowerModel, Decimal, Creature, CardModel) | Hook | 战斗 | — | — |
| **事件** | | | | | | |
| `AfterPreventingBlockClear` | Task | (ICombatState, AbstractModel, Creature) | Hook | 事件 | — | — |
| `AfterPreventingDeath` | Task | (IRunState, ICombatState, AbstractModel, Creature) | Hook | 事件 | — | — |
| `AfterPreventingDraw` | Task | (ICombatState, AbstractModel) | Hook | 事件 | — | — |
| **休息处** | | | | | | |
| `AfterRestSiteHeal` | Task | (IRunState, Player, Boolean) | Hook | 休息处 | ✅ | — |
| `AfterRestSiteSmith` | Task | (IRunState, Player) | Hook | 休息处 | ✅ | — |
| **奖励** | | | | | | |
| `AfterRewardTaken` | Task | (IRunState, Player, Reward) | Hook | 奖励 | ✅ | ✅ |
| **其它** | | | | | | |
| `AfterRoomEntered` | Task | (IRunState, AbstractRoom) | Hook | 其它 | ✅ | ✅ |
| **卡牌** | | | | | | |
| `AfterShuffle` | Task | (ICombatState, PlayerChoiceContext, Player) | Hook | 卡牌 | — | — |
| **战斗** | | | | | | |
| `AfterSideTurnEnd` | Task | (ICombatState, CombatSide, IEnumerable<>) | Hook | 战斗 | — | — |
| `AfterSideTurnStart` | Task | (ICombatState, CombatSide, IReadOnlyList<>) | Hook | 战斗 | — | — |
| `AfterStarsGained` | Task | (ICombatState, Int32, Player) | Hook | 战斗 | — | — |
| `AfterStarsSpent` | Task | (ICombatState, Int32, Player) | Hook | 战斗 | — | — |
| `AfterSummon` | Task | (ICombatState, PlayerChoiceContext, Player, Decimal) | Hook | 战斗 | — | — |
| `AfterTakingExtraTurn` | Task | (ICombatState, Player, AbstractModel) | Hook | 战斗 | — | — |
| **幕/层** | | | | | | |
| `BeforeActEntered` | Task | (IRunState) | Hook | 幕/层 | — | — |
| **战斗** | | | | | | |
| `BeforeAttack` | Task | (ICombatState, AttackCommand) | Hook | 战斗 | — | — |
| `BeforeBlockGained` | Task | (ICombatState, Creature, Decimal, ValueProp, CardModel) | Hook | 战斗 | — | — |
| **卡牌** | | | | | | |
| `BeforeCardAutoPlayed` | Task | (ICombatState, CardModel, Creature, AutoPlayType) | Hook | 卡牌 | — | — |
| `BeforeCardPlayed` | Task | (ICombatState, CardPlay) | Hook | 卡牌 | — | — |
| `BeforeCardRemoved` | Task | (IRunState, CardModel) | Hook | 卡牌 | — | — |
| **奖励** | | | | | | |
| `BeforeCombatRewardOffered` | Task | (RewardsSet, IRunState, CombatRoom) | Hook | 奖励 | ✅ | ✅ |
| **战斗** | | | | | | |
| `BeforeCombatStart` | Task | (IRunState, ICombatState) | Hook | 战斗 | — | — |
| `BeforeDamageReceived` | Task | (PlayerChoiceContext, IRunState, ICombatState, Creature, Decimal, ValueProp, Creature, CardModel) | Hook | 战斗 | — | — |
| `BeforeDeath` | Task | (IRunState, ICombatState, Creature) | Hook | 战斗 | — | — |
| **卡牌** | | | | | | |
| `BeforeFlush` | Task | (ICombatState, Player) | Hook | 卡牌 | — | — |
| `BeforeHandDraw` | Task | (ICombatState, Player, PlayerChoiceContext) | Hook | 卡牌 | — | — |
| **其它** | | | | | | |
| `BeforeOptionChosen` | Task | (EventOption) | NEventRoom | 其它 | — | — |
| **药水** | | | | | | |
| `BeforePotionUsed` | Task | (IRunState, ICombatState, PotionModel, Creature) | Hook | 药水 | — | — |
| **战斗** | | | | | | |
| `BeforePowerAmountChanged` | Task | (ICombatState, PowerModel, Decimal, Creature, Creature, CardModel) | Hook | 战斗 | — | — |
| **其它** | | | | | | |
| `BeforeRoomEntered` | Task | (IRunState, AbstractRoom) | Hook | 其它 | ✅ | ✅ |
| **战斗** | | | | | | |
| `BeforeSideTurnEnd` | Task | (ICombatState, CombatSide, IEnumerable<>) | Hook | 战斗 | — | — |
| `BeforeSideTurnStart` | Task | (ICombatState, CombatSide, IReadOnlyList<>) | Hook | 战斗 | — | — |
| `IterateCombatHookListeners` | IEnumerable<> | (ICombatState) | Hook | 战斗 | — | — |
| `ModifyAttackHitCount` | Decimal | (ICombatState, AttackCommand, Int32) | Hook | 战斗 | — | — |
| `ModifyBlock` | Decimal | (ICombatState, Creature, Decimal, ValueProp, CardModel, CardPlay, IEnumerable<>&) | Hook | 战斗 | — | — |
| **卡牌** | | | | | | |
| `ModifyCardBeingAddedToDeck` | CardModel | (IRunState, CardModel, List<>&) | Hook | 卡牌 | — | — |
| `ModifyCardPlayCount` | Int32 | (ICombatState, CardModel, Int32, Creature, List<>&) | Hook | 卡牌 | — | — |
| `ModifyCardPlayResultLocation` | CardLocation | (ICombatState, CardModel, Boolean, ResourceInfo, CardLocation, IEnumerable<>&) | Hook | 卡牌 | — | — |
| **奖励** | | | | | | |
| `ModifyCardRewardAlternatives` | IEnumerable<> | (IRunState, Player, CardReward, List<>) | Hook | 奖励 | ✅ | ✅ |
| `ModifyCardRewardCreationOptions` | CardCreationOptions | (IRunState, Player, CardCreationOptions) | Hook | 奖励 | — | — |
| `ModifyCardRewardUpgradeOdds` | Decimal | (IRunState, Player, CardModel, Decimal) | Hook | 奖励 | — | — |
| **战斗** | | | | | | |
| `ModifyDamage` | Decimal | (IRunState, ICombatState, Creature, Creature, Decimal, ValueProp, CardModel, CardPlay, ModifyDamageHookType, CardPreviewMode, IEnumerable<>&) | Hook | 战斗 | — | — |
| `ModifyDamageInternal` | Decimal | (IRunState, ICombatState, Creature, Creature, Decimal, ValueProp, CardModel, CardPlay, ModifyDamageHookType, List<>&) | Hook | 战斗 | — | — |
| `ModifyEnergyCostInCombat` | Decimal | (ICombatState, CardModel, Decimal) | Hook | 战斗 | — | — |
| `ModifyEnergyGain` | Decimal | (ICombatState, Player, Decimal, IEnumerable<>&) | Hook | 战斗 | — | — |
| **休息处** | | | | | | |
| `ModifyExtraRestSiteHealText` | IReadOnlyList<> | (IRunState, Player, IReadOnlyList<>) | Hook | 休息处 | — | — |
| `ModifyExtraRestSiteMendText` | IReadOnlyList<> | (IRunState, Player, IReadOnlyList<>) | Hook | 休息处 | — | — |
| **地图** | | | | | | |
| `ModifyGeneratedMap` | ActMap | (IRunState, ActMap, Int32) | Hook | 地图 | — | — |
| `ModifyGeneratedMapLate` | ActMap | (IRunState, ActMap, Int32) | Hook | 地图 | — | — |
| **其它** | | | | | | |
| `ModifyGoldGained` | Decimal | (IRunState, ICombatState, Decimal, Player, IEnumerable<>&) | Hook | 其它 | — | — |
| **卡牌** | | | | | | |
| `ModifyHandDraw` | Decimal | (ICombatState, Player, Decimal, IEnumerable<>&) | Hook | 卡牌 | — | — |
| **其它** | | | | | | |
| `ModifyHpLost` | Decimal | (IRunState, ICombatState, Creature, Decimal, ValueProp, Creature, CardModel, HpLossHookPhase, IEnumerable<>&) | Hook | 其它 | — | — |
| **战斗** | | | | | | |
| `ModifyKeywordsInCombat` | Void | (ICombatState, CardModel, ISet<>) | Hook | 战斗 | — | — |
| `ModifyMaxEnergy` | Decimal | (ICombatState, Player, Decimal) | Hook | 战斗 | — | — |
| **商店** | | | | | | |
| `ModifyMerchantCardCreationResults` | Void | (IRunState, Player, List<>) | Hook | 商店 | — | — |
| `ModifyMerchantCardPool` | IEnumerable<> | (IRunState, Player, IEnumerable<>) | Hook | 商店 | — | — |
| `ModifyMerchantCardRarity` | CardRarity | (IRunState, Player, CardRarity) | Hook | 商店 | — | — |
| `ModifyMerchantPrice` | Decimal | (IRunState, Player, MerchantEntry, Decimal) | Hook | 商店 | ✅ | ✅ |
| **事件** | | | | | | |
| `ModifyNextEvent` | EventModel | (IRunState, EventModel) | Hook | 事件 | — | — |
| **地图** | | | | | | |
| `ModifyOddsIncreaseForUnrolledRoomType` | Single | (IRunState, RoomType, Single) | Hook | 地图 | — | — |
| **战斗** | | | | | | |
| `ModifyOrbPassiveTriggerCount` | Int32 | (ICombatState, OrbModel, Int32, List<>&) | Hook | 战斗 | — | — |
| `ModifyOrbValue` | Decimal | (ICombatState, OrbModel, Decimal) | Hook | 战斗 | — | — |
| `ModifyPowerAmountGiven` | Decimal | (ICombatState, PowerModel, Creature, Decimal, Creature, CardModel, IEnumerable<>&) | Hook | 战斗 | — | — |
| `ModifyPowerAmountReceived` | Decimal | (ICombatState, PowerModel, Creature, Decimal, Creature, IEnumerable<>&) | Hook | 战斗 | — | — |
| `ModifyPreBlockDamageTarget` | Creature | (ICombatState, Creature, Decimal, ValueProp, Creature) | Hook | 战斗 | — | — |
| **休息处** | | | | | | |
| `ModifyRestSiteHealAmount` | Decimal | (IRunState, Creature, Decimal) | Hook | 休息处 | — | — |
| `ModifyRestSiteHealRewards` | IEnumerable<> | (IRunState, Player, List<>, Boolean) | Hook | 休息处 | — | ✅ |
| `ModifyRestSiteOptions` | IEnumerable<> | (IRunState, Player, ICollection<>) | Hook | 休息处 | ✅ | — |
| **奖励** | | | | | | |
| `ModifyRewards` | IEnumerable<> | (IRunState, Player, List<>, AbstractRoom) | Hook | 奖励 | — | ✅ |
| **卡牌** | | | | | | |
| `ModifyShuffleOrder` | Void | (ICombatState, Player, List<>, Boolean) | Hook | 卡牌 | — | — |
| **战斗** | | | | | | |
| `ModifyStarCost` | Decimal | (ICombatState, CardModel, Decimal) | Hook | 战斗 | — | — |
| `ModifySummonAmount` | Decimal | (ICombatState, Player, Decimal, AbstractModel) | Hook | 战斗 | — | — |
| `ModifyUnblockedDamageTarget` | Creature | (ICombatState, Creature, Decimal, ValueProp, Creature) | Hook | 战斗 | — | — |
| **地图** | | | | | | |
| `ModifyUnknownMapPointRoomTypes` | IReadOnlySet<> | (IRunState, IReadOnlySet<>) | Hook | 地图 | — | — |
| **其它** | | | | | | |
| `ModifyXValue` | Int32 | (ICombatState, CardModel, Int32) | Hook | 其它 | — | — |
| **卡牌** | | | | | | |
| `ShouldAddToDeck` | Boolean | (IRunState, CardModel, AbstractModel&) | Hook | 卡牌 | — | — |
| **其它** | | | | | | |
| `ShouldAfflict` | Boolean | (ICombatState, CardModel, AfflictionModel) | Hook | 其它 | — | — |
| **事件** | | | | | | |
| `ShouldAllowAncient` | Boolean | (IRunState, Player, AncientEventModel) | Hook | 事件 | — | — |
| **地图** | | | | | | |
| `ShouldAllowFreeTravel` | Boolean | (IRunState) | Hook | 地图 | — | — |
| **战斗** | | | | | | |
| `ShouldAllowHitting` | Boolean | (ICombatState, Creature) | Hook | 战斗 | — | — |
| **商店** | | | | | | |
| `ShouldAllowMerchantCardRemoval` | Boolean | (IRunState, Player) | Hook | 商店 | — | ✅ |
| **奖励** | | | | | | |
| `ShouldAllowSelectingMoreCardRewards` | Boolean | (IRunState, Player, CardReward) | Hook | 奖励 | — | — |
| **战斗** | | | | | | |
| `ShouldAllowTargeting` | Boolean | (ICombatState, Creature, AbstractModel&) | Hook | 战斗 | — | — |
| `ShouldClearBlock` | Boolean | (ICombatState, Creature, AbstractModel&) | Hook | 战斗 | — | — |
| `ShouldCreatureBeRemovedFromCombatAfterDeath` | Boolean | (ICombatState, Creature) | Hook | 战斗 | — | — |
| `ShouldDie` | Boolean | (IRunState, ICombatState, Creature, AbstractModel&) | Hook | 战斗 | — | — |
| **休息处** | | | | | | |
| `ShouldDisableRemainingRestSiteOptions` | Boolean | (IRunState, Player) | Hook | 休息处 | — | — |
| **卡牌** | | | | | | |
| `ShouldDraw` | Boolean | (ICombatState, Player, Boolean, AbstractModel&) | Hook | 卡牌 | — | — |
| **其它** | | | | | | |
| `ShouldEtherealTrigger` | Boolean | (ICombatState, CardModel) | Hook | 其它 | — | — |
| **卡牌** | | | | | | |
| `ShouldFlush` | Boolean | (ICombatState, Player) | Hook | 卡牌 | — | — |
| **药水** | | | | | | |
| `ShouldForcePotionReward` | Boolean | (IRunState, Player, RoomType) | Hook | 药水 | — | — |
| **战斗** | | | | | | |
| `ShouldGainStars` | Boolean | (ICombatState, Decimal, Player) | Hook | 战斗 | — | — |
| **奖励** | | | | | | |
| `ShouldGenerateTreasure` | Boolean | (IRunState, Player) | Hook | 奖励 | — | — |
| **战斗** | | | | | | |
| `ShouldPayExcessEnergyCostWithStars` | Boolean | (ICombatState, Player) | Hook | 战斗 | — | — |
| **其它** | | | | | | |
| `ShouldPlay` | Boolean | (ICombatState, CardModel, AbstractModel&, AutoPlayType) | Hook | 其它 | — | — |
| **战斗** | | | | | | |
| `ShouldPlayerResetEnergy` | Boolean | (ICombatState, Player) | Hook | 战斗 | — | — |
| `ShouldPowerBeRemovedOnDeath` | Boolean | (PowerModel) | Hook | 战斗 | — | — |
| **地图** | | | | | | |
| `ShouldProceedToNextMapPoint` | Boolean | (IRunState) | Hook | 地图 | — | — |
| **药水** | | | | | | |
| `ShouldProcurePotion` | Boolean | (IRunState, ICombatState, PotionModel, Player) | Hook | 药水 | — | — |
| **商店** | | | | | | |
| `ShouldRefillMerchantEntry` | Boolean | (IRunState, MerchantEntry, Player) | Hook | 商店 | — | — |
| **战斗** | | | | | | |
| `ShouldStopCombatFromEnding` | Boolean | (ICombatState) | Hook | 战斗 | — | — |
| `ShouldTakeExtraTurn` | Boolean | (ICombatState, Player, AbstractModel&) | Hook | 战斗 | — | — |
| **奖励** | | | | | | |
| `TryModifyCardRewardOptions` | Boolean | (IRunState, Player, List<>, CardCreationOptions, List<>&) | Hook | 奖励 | ✅ | ✅ |
| `TryReplaceDefaultRoomRewards` | Boolean | (IRunState, Player, List<>, AbstractRoom) | Hook | 奖励 | — | — |

<!-- END GENERATED: hooks -->

---

## 2. 逐项回答 `PROBE-GAPS.md` §3 的"离线定不了"

H5 的验收要求：H4 §3 里每一项都必须能在这张表里查到"有没有对应 hook"。

| H4 §3 的条目 | 本表能否回答 | 结论 |
|---|---|---|
| 游戏里到底有多少类决策点 | ✅ | Hook 方法全集见生成区块，按领域分类 |
| `options` 能否在不崩客户端的前提下取到 | ✅ | `ModifyCardRewardCreationOptions` 返回 `CardCreationOptions`，候选池在回调里可达；取不到是 **Probe 的 depth=0 限制**，不是 Hook 缺失 |
| 事件/休息处的候选是否只能靠轮询 | ✅ | 事件无选项 hook（只有 `ModifyNextEvent`）→ 只能轮询；休息处有 `ModifyRestSiteOptions` → 不需要轮询 |

### 其余常见问题

| 问题 | 答案 | 依据 |
|---|---|---|
| **Boss 遗物选择能不能挂 hook？** | **不能。** 154 个 Hook 名字里没有一个含 `Relic`。 | 分类「遗物」在生成表里**一个条目都没有** |

> ⚠️ **2026-12-05 14:45 更正（原文保留）**：上面这条说的是"没有**专用**的遗物 hook"，这点仍然成立。
> 但 **遗物候选并非完全拿不到** —— `Recording/Recorder.cs:OnRewardsOffered` 从
> `BeforeCombatRewardOffered` 的参数 `rewardsSet.Rewards[].Relic` 里取到了候选，
> 实测某局第 13/23/29 层各有 3 个遗物候选。
> **但这不是"候选完备"的证据**：同一行的 warnings 记录是
> `relic rewards offered f13 …: 1 candidates → 2 → 3`，
> 说明候选是**同一次奖励里被多次调用逐条追加**的，不是"一次呈现的三个"。
> 详见 `docs/DATA-AUDIT.md` §9。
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
node tools/dump-hooks.mjs                 # 反射优先，重写本文生成区块
node tools/dump-hooks.mjs --json          # 机器可读（含 phantomRecorder/phantomProbe）
node tools/dump-hooks.mjs --no-reflect    # 强制走 XML 降级（无返回类型）
node tools/dump-hooks.mjs --game <dir>    # 指定托管库目录
node tools/dump-hooks.mjs --xml <path>    # 指定 sts2.xml
```

`sts2.xml` 随游戏更新而变化，所以这份清单**不是一次性结论**：
游戏大版本更新后重跑一次，`Recorder` 里失效的名字会立刻显形（脚本会打印"Recorder 里有、Hook 里没有的名字"）。
