# 《极速漂移 · APEX KART》技术架构文档 (TDD)

> **运行栈**：原生 ES Modules + Three.js r170 (`vendor/three.module.min.js`) + WebGL2 + Web Audio API + Node.js 静态服务 (`server.mjs`)  
> **零外部依赖**：无需打包器、无需外部 CDN，所有纹理、着色器、3D 几何体与声学合成均本地自包含运行。

---

## 1. 系统整体架构

```mermaid
flowchart TB
    subgraph Entry["启动与交互层"]
        HTML["index.html / styles.css"]
        Menu["MenuController (3D车库 / 赛道大厅)"]
        HUD["HUDController (仪表盘 / 俯视小地图 / 结算)"]
        Main["ApexKartGame (main.js 固定步长主循环)"]
    end

    subgraph Core["60Hz 固定步长仿真内核"]
        Phys["KartPhysics (2D动量漂移 + 胶囊刚体碰撞)"]
        Skill["SkillSystem (6车被动/主动技能修改器)"]
        AI["AIDriver (曲率预判 + 避让超车)"]
        Ghost["GhostSystem (20Hz 压缩录制/插值回放)"]
        Spline["TrackSpline (960采样样条 + 层锁C1投影)"]
    end

    subgraph Modeling["程序化高精 3D 建模与资源层"]
        Sculptor["meshSculptor.js (放样 / 细分 / 机翼 / 车胎)"]
        KartB["kartBuilder.js (6独立底盘 + 精确半圆轮拱)"]
        TrackB["trackBuilder.js (道路网格 / 无柱立交 / 指示牌)"]
        PropB["propBuilder.js (6主题雕塑地标)"]
        TexF["textureFactory.js (Clearcoat PBR / 2K贴图)"]
    end

    subgraph RenderAudio["WebGL2 渲染与声学层"]
        SceneM["SceneManager (PMREM / 4xMSAA / Bloom / ACES)"]
        VFX["VFXSystem (池化火花 / 胎痕 / 主题天气粒子)"]
        Cam["CameraRig (追尾弹性镜头 / 后视镜)"]
        Audio["SoundEngine (4档引擎 / 胎噪 / 132BPM BGM)"]
    end

    Main --> Menu & HUD & Phys & AI & Ghost & SceneM & VFX & Cam & Audio
    Phys <--> Spline & Skill
    AI --> Phys & Spline
    KartB --> Sculptor & TexF
    TrackB --> Spline & PropB & TexF
    SceneM --> TexF
```

### 模块目录职责表

| 路径 | 核心职责 |
| --- | --- |
| `server.mjs` | 零依赖 Node HTTP 静态服务器，支持自动端口顺延、`Cache-Control: no-cache` 与完整 ESM/图片 MIME 映射 |
| `src/main.js` | 顶层应用状态机（`menu / countdown / racing / paused / finished`）、`FIXED_DT = 1/60` 固定步长累加器与 `renderAlpha` 渲染插值 |
| `src/config/karts.js` | 6 车数值、物理曲线、色板、被动/主动技能元数据与轮组规格 |
| `src/config/tracks.js` | 6 赛道 3D 控制点 `[x, y, z, halfWidth, bankDeg, surface, hasWalls]`、主题光照与地面模式 |
| `src/assets/meshSculptor.js` | 多截面汽车放样 (`loftAutomotiveHull`)、带折痕 Catmull-Clark 细分、NACA 机翼 (`createAirfoilWing`)、Lathe 轮胎与变径管件 (`createSweptTube`) |
| `src/assets/kartBuilder.js` | 6 套独立底盘构建器 + `createArchedFlank()` 三角函数精算半圆轮拱镂空 + 变形尾翼/推进器动画接口 |
| `src/assets/textureFactory.js` | Stylized Clearcoat PBR 材质工厂（自定义 Fresnel 边缘高光 `onBeforeCompile`）、2K 路面/碳纤/草地/弯道指示牌程序纹理 |
| `src/assets/propBuilder.js` | 城镇彩旗、别墅、红木树、矿山木架、科幻塔楼、赛博摩天楼等主题地标工厂 |
| `src/track/trackSpline.js` | 闭合离心 Catmull-Rom 样条、无扭转侧倾标架、`curvature` 曲率预计算与层锁 $C^1$ 连续 `projectPoint` |
| `src/track/trackBuilder.js` | 路面带、红白路肩、护栏、立交净空校验桥墩、弯道外侧 `<<<< / >>>>` 指示牌、起终点龙门与地表锚定地标 |
| `src/physics/kartPhysics.js` | 2D 平面动量可变半径漂移状态机、平滑护栏滑动与 `resolveKartCollisions()` 双球胶囊牛顿碰撞求解器 |
| `src/physics/skillSystem.js` | 6 车被动加成与 `[E]` 主动技能充能/倒计时/修改器输出 |
| `src/ai/aiDriver.js` | 基于前瞻样条曲率的真实物理 AI（与玩家走完全相同的 `KartPhysics` 引擎） |
| `src/replay/ghostSystem.js` | 20Hz 压缩轨迹记录、`localStorage` (`apex_kart_records_v2_`) 持久化与二分查找姿态插值 |
| `src/rendering/sceneManager.js` | WebGL2 渲染器、PMREM 天空盒反射、阴影网格对齐 (`updateShadowFollow`)、4x MSAA 与 4-Pass 选择性 Bloom 后处理 |
| `src/rendering/vfxSystem.js` | 零 GC 池化粒子（720 火花 `Points`、360 胎痕 `InstancedMesh`、420 天气粒子） |
| `src/rendering/cameraRig.js` | 弹性跟随镜头、漂移弯心提前探视、动态 FOV 推拉、3 档距离预设与 `[B]` 后视镜 |
| `src/audio/soundEngine.js` | Web Audio 双振荡器 4 档柔和低通引擎、带通胎擦声、事件音效与前瞻调度 132 BPM C 大调 BGM |
| `src/ui/menuController.js` | 3D 车库列表、五维属性雷达图 Canvas、赛道卡片大厅与赛制配置 |
| `src/ui/hudController.js` | 局内实时 HUD、排名表、技巧连击飘字与右手系俯视小地图渲染器 |
| `scripts/build-check.mjs` | 基于 Node v24 `module.registerHooks` 的 13 组无头检查 |

---

## 2. 坐标系与手性统一规范

全引擎严格统一在 **Three.js 右手 3D 坐标系**下，消除任何左右镜像或旋转符号错误：

| 概念 | 数学定义 | 说明 |
| --- | --- | --- |
| 车体航向角 $\theta$ (`heading`) | $\vec{F}(\theta) = (\sin\theta, 0, \cos\theta)$ | $\theta = 0$ 朝向 $+Z$；$\theta = +\pi/2$ 朝向 $+X$ |
| 车体局部左手基 | $\vec{L}(\theta) = \vec{U} \times \vec{F} = (\cos\theta, 0, -\sin\theta)$ | `Matrix4.makeBasis(left, up, forward)` 行列式 $\det = +1$ |
| 转向输入 `steer` | 左转 `+1`（$\dot{\theta} > 0$）、右转 `-1`（$\dot{\theta} < 0$） | 正偏航角速度对应绕 $+Y$ 逆时针左转 |
| 侧滑角 $\beta$ (`slipAngle`) | $\beta = \text{wrap}(\theta_{\text{head}} - \theta_{\text{vel}})$ | 左漂为正，右漂为负 |
| 赛道曲率 `curvature` | $(\vec{F}_{i+w} - \vec{F}_{i-w}) \cdot \vec{L}_i$ | $> 0$ 左弯、$< 0$ 右弯 |
| 2D 俯视小地图投影 | $(x, z) \mapsto (x \cdot s + x_0,\; z \cdot s + y_0)$ | 从 $+Y$ 正上方俯视：右 `$+X$`、上 `$-Z$`、下 `$+Z$`，与 3D 左右弯 100% 同向 |
| 小地图玩家箭头朝向 | `atan2(fy2 - py, fx2 - px)` | 直接把 `(pos + forward)` 经同一个 `minimapTransform` 映射，杜绝手算旋转符号偏差 |
| 弯道外侧指示牌朝向 | `signGroup.rotateY(-outSide * 0.42)` | 将 `-Z` 牌面微斜向赛道中心迎向来车，配合 `BoxGeometry` `-Z` 面原生无镜像 UV |

---

## 3. 程序化高精 3D 建模与精确轮拱管线

1. **多截面放样 (`loftAutomotiveHull`)**：
   - 在 `src/assets/meshSculptor.js` 中对纵向控制截面执行 Hermite 平滑插值，按超椭圆幂次 (`crown / chine / deckPinch / cockpitDip`) 塑造圆润光顺的汽车 A 级曲面，自动生成连续顶点法线与弧长 UV。
2. **精确半圆轮拱镂空 (`createArchedFlank`)**：
   - 在 `src/assets/kartBuilder.js` 中，为宽体全包围车型（棉花糖 / 合金 / 爆烈 / 游侠）计算底边 `bottomY` 与轮拱圆的精确三角交角：
     $$\alpha = \arcsin\!\left(\text{clamp}\!\left(\frac{y_{\text{wheel}} - y_{\text{bottom}}}{R_{\text{arch}}},\,-0.88,\,0.88\right)\right)$$
   - 通过 `shape.absarc(z_w, y_w, R, -\alpha, \pi + \alpha, false)` 从裙边平滑切入圆拱并绕过轮胎顶部（上轮廓线严格高于 `y_w + R + 0.12m`，杜绝自交与穿模），外缘再以 `addWheelArchLip()` 环面轮眉收口，并施加微倾 `rotation.z`（tumblehome）增强跑车雕塑感。
3. **动态变形机构**：
   - 每辆车输出统一的 `updateVisuals(dt, state)` 接口，根据 `boostIntensity` 与 `skillActive` 驱动 `wingLeftPivot / wingRightPivot` 相对各自基准位平滑展开、推动 `thrusterPods[]` 向后滑出并点亮双层叠加态等离子火焰（普通/小喷/蓝紫 CWW/专属技能色）。

---

## 4. 赛道样条与层锁 $C^1$ 空间查询

- **无扭转侧倾标架**：`TrackSpline._buildMainSamples()` 在 960 个均匀弧长采样点上以 `worldUp × tangent` 生成无自转水平左向量，再绕切线旋转 `bankRad` 施加弯道倾角，确保全环闭合并无万向节翻转。
- **层锁 $C^1$ 连续投影 (`projectPoint`)**：
  - 优先在上一帧进度 `hintT` 左右 `±8%` 窗口内搜索，并对垂直高度差施加 `4.5×` 权重（`dx² + dz² + 4.5 dy²`），彻底避免跨线立交桥上下两层误吸附。
  - 找到最近采样点后沿前后相邻切线段做线性精化插值（`centerPos / forward / up / t`），消除离散采样步进导致的 16Hz 车身高度/法线微颤。
- **净空检测建桥**：`trackBuilder.js` 在放置立交桥墩与路侧树木前，会遍历全部非邻近赛道采样点检测水平与垂直净空；若下方为可行驶路面，自动切换为无柱净跨梁桥，且所有地面道具严格锚定于 `cfg.groundY`。

---

## 5. 60Hz 2D 动量漂移物理与胶囊刚体碰撞

### 5.1 2D 平面动量可变半径漂移
- 物理循环固定 `FIXED_DT = 1/60s`，维护世界空间平面速度矢量 $\vec{v} = (v_x, 0, v_z)$、航向 $\theta$ 与偏航角速度 $\omega$。
- **渐进转向**：对键盘离散输入做不对称斜坡平滑与二次非线性曲线（`0.62|s| + 0.38s²`），100ms 轻点仅转向 `~1.1°`，兼顾直道微调精度与急弯满舵响应。
- **连续可变漂移半径**：漂移态根据相对转向 `relSteer = smoothedSteer * driftDir` 在 `[-1, +1]` 连续插值偏航倍率：
  - `relSteer = +1`（内打）：`curveFactor = 1.28`，紧贴发夹弯心；
  - `relSteer = 0`（中立）：`curveFactor = 0.44`（拖漂 `0.34`），优雅大弧滑行；
  - `relSteer = -1`（反打）：`curveFactor = -0.10` 且横向抓地力自动提升 `+1.95`，在不中断漂移的前提下顺滑拉宽出弯远离内墙。
- 每步在航向坐标系内分解 `(vFwd, vLat)`，纵向执行引擎加速/硬极速上限锁（`1.46 × maxSpeed`），横向按指数衰减 $v_{\text{lat}} \leftarrow v_{\text{lat}} \cdot e^{-k_{\text{grip}} \Delta t}$ 还原真实轮胎侧偏抓地感。

### 5.2 双球胶囊牛顿刚体碰撞 (`resolveKartCollisions`)
- 每辆车用沿车头方向偏移 `±0.72m`、半径 `0.88m` 的前后两球近似真实 `3.1m × 1.8m` 矩形投影，遍历两车 `2×2` 球对取最深穿透接触点。
- **位置分离 + 法向动量脉冲**：按质量倒数 `1 / mass` 分配分离位移与恢复系数 `e = 0.28` 的弹性冲量 $j = \frac{-(1+e) v_n}{m_A^{-1} + m_B^{-1}}$，实现真实追尾推射与轻重车对抗。
- **切向擦门摩擦 + 右手系偏航扭矩**：施加 `friction = 0.14` 切向阻力，并按 $\tau_y = r_z J_x - r_x J_z$ 施加限幅偏航扭矩，侧碰前杠时车头自然向外弹偏。

---

## 6. WebGL2 渲染与后处理

V6 把车库和赛道的曝光分开设置。
1. **固定步长帧间插值**：`KartPhysics` 每步保存 `prevPos / prevUp / prevHeading`，主循环按 `renderAlpha = accum / FIXED_DT` 对车身位置、路面法线与偏航角做平滑插值，并同步喂给跟随相机。
2. 精细模式优先用浮点渲染目标，并查询硬件支持的抗锯齿采样数，最多 4 倍。没有浮点颜色附件时使用 8 位目标，关闭环境反射并补足环境光。光晕纹理宽高各为场景的三分之一。最终合成统一执行一次 ACES 映射和 sRGB 编码。流畅模式关闭多重采样，把画布宽高调为页面 CSS 尺寸的 75%。
3. **阴影防抖与防自影条纹**：赛车开启 `castShadow = true`、关闭 `receiveShadow = false` 杜绝斜向自影伪影；`updateShadowFollow()` 按 `2.0m` 世界像素网格吸附太阳光阴影视锥消除阴影游泳；贴地接触阴影使用 `polygonOffset` 消除路面 Z-Fighting。
4. 每个场景先用程序化天空，照片加载成功后再替换。缓存按场景区分，已离开赛道的异步请求只更新对应缓存。退出车库时会释放本次访问建立的所有车型几何与材质，共用纹理保留。
5. **车库三点平行柔光**：以三向 `DirectionalLight`（暖主光 + 冰蓝侧补光 + 轮廓背光）配 `roughness = 0.40` 哑光石墨转盘，兼顾车漆通透与地面纯净。

---

### 城镇与赛车建模

- `highwayTown.js` 按赛道位置摆放街屋、树木和地标，使用整圈路径检查占地。静态布景按 64 米分区合并，近处补门檐、路边反光片和植被。风车叶片使用独立旋转轴。道路和碰撞仍由原样条生成。
- `driver01.js` 把两只手固定在方向盘上。手的位置变换到上身坐标系后，肩、肘和手腕共同确定两段袖子的朝向与长度。
- `geometryBatch.js` 合并同一个活动节点下的静态零件。对手离开玩家 39 米后切换为简化网格，回到 31 米内时恢复完整模型。两个距离不同可避免临界处反复切换。
- 幽灵回放优先使用记录中保存的车型。八车比赛只更新成绩，已有的计时轨迹仍可回看。旧记录没有单独的回放时间和车型时沿用原字段。

## 7. Web Audio 程序化声学系统

- **分车型 4 档引擎**：`SoundEngine` 使用 `triangle + sine` 双低通滤波振荡器，按车速映射到 4 个虚拟档位锯齿换挡曲线与柔和滤波截止频率，消除刺耳高频蜂鸣。
- **漂移与竞速反馈**：粉红/白噪经带通滤波模拟柔和沥青胎擦声（按 `sparkLevel` 微调亮度）；氮气、小喷、最佳化蓝火、连漂与技能均配有独立音程包络音效。
- **132 BPM 跑跑风 BGM**：基于 `AudioContext.currentTime` 前瞻调度 16 分音符步进器，实时合成底鼓、军鼓、踩镲、C 大调轻快跳跃贝斯、温暖电钢和弦与阳光主旋律。

---

## 8. 自动化校验与质量保障

运行 `node scripts/build-check.mjs` 将通过 Node v24 `registerHooks` 将 `'three'` 映射至本地 `vendor/three.module.min.js`，无头执行以下 **13 组检查**。

1. **6 车几何完整性**：验证全部 6 辆 V6 独立底盘赛车可正常构建、顶点数与三角面达标（`约 2.1 万至 2.9 万个三角面/车`）、零 `NaN` 坐标、变形推进节点齐全。
2. **6 赛道数学与纯竞速约束**：验证全部 6 赛道 $C^1$ 闭环、高平地占比、0 加速带/跳台/近道、右手标架行列式、跨线立交上下净空（`horiz > 18.5m || vert > 13.5m`）及 `projectPoint` 精度。
3. **巡航速度与渐进转向标定**：验证巡航速度落于 `36 ~ 43 m/s`（`190 ~ 215 KM/H`）、100ms 轻点转向 `0.5° ~ 6.0°`。
4. **超级起步验证**：断言超级起步显著领先普通起步。
5. **完整跑跑漂移机制**：串联验证最佳化蓝火集气、断位双喷（`miniCharges === 2`）、小喷爆发、连漂计数（`chainCount >= 2`）与 CWW 极速突破。
6. **6 车差异化与 AI 完赛**：验证爆烈极速显著领先棉花糖、全部 6 项 `[E]` 技能正确触发，且 AI 在「森林发夹」稳定连续驾驶 20 秒无卡死/飞出。
7. **可变半径漂移与牛顿碰撞**：验证漂移中内打（`54°`）与反打（`14°`）产生明显弧度差且不中断漂移，追尾碰撞将后车动量真实传递给前车。
8. **360° 小地图箭头与方向手性回归测试**：在全部 8 个罗盘航向角断言小地图箭头方向点积 `> 0.9999`、3D 左转对应小地图逆时针左转、`城镇高速公路` 1 号弯为真左弯、碰撞前左角产生向右偏航角速度（`angularVel < 0`）。
9. 尖锋的两翼、端板和支架接触，手套握住方向盘，头盔避开座椅和车身，喷口展开后能复位。
10. 棉花糖的尾灯有支撑，游侠背鳍避开头盔。
11. 城镇布景占地和路面以上至 5.5 米的布景顶点与赛道边缘保留距离。
12. 六种对手车的简化网格能正确切换，并保留喷焰。
13. 幽灵模型隐藏车底阴影平面，位置和跨角度边界的朝向能平滑插值。
