# Supabase 共享替餐

页面打开即读取同一份共享方案。访客无需登录，也无需私密链接。任何访客都可以读取、修改共享替餐；请勿存放个人信息。原菜单及截图仍从 Git 的静态资源加载，不受此接口影响。Supabase 新增的菜品、替餐和推荐偏好不自动写回 Git，生产联调前请单独备份已有共享状态。

## 启用

1. 在 Supabase 启用 Data API（暴露 `public` schema），按文件名顺序执行 `supabase/migrations/` 下尚未执行的迁移。已经执行过第一份迁移时，只执行第二份。无需部署 Edge Function；如果以前单独部署过旧函数，请从项目中下线。
2. 给 Vite 配置 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`（旧版可用 `VITE_SUPABASE_ANON_KEY`），重新启动或构建。只使用公开 key，不使用 `service_role` 或 `sb_secret_`。未配置的构建仍提供只读静态菜单。
3. 打开普通页面即可编辑。生产联调先读取确认基线，再用临时测试记录验证保存、重新加载、导出和恢复，不覆盖已有替餐。

## 浏览器缓存

有缓存时先显示上次成功同步的替餐，再在后台调用现有读取接口。同步或保存成功后更新当前浏览器的缓存；失败时保留旧缓存，仅供查看，等同步成功后再编辑、打印或导出。此流程不需要版本号或新增数据库迁移。

## 接口与测试

`POST /rest/v1/rpc/leleat_substitutions` 的请求体为 `{"p_request":{"action":"load"}}`；保存将 action 改为 `save`，并提供 `dishId`、`selection`。`selection: null` 是明确清除替餐；同时传 `restore: true` 则移除覆盖、恢复原先逻辑。保存可以同时更新 `custom` 和 `preference`。成功返回 `{state:{overrides,custom,preferences}}`。`anon` 仅获得此专用 RPC 入口，不获得底层表权限。不同菜的更新独立保留；同一道菜以最后一次成功保存为准。

前端回归测试使用 `npm test`。SQL 断言在执行过迁移的本地库运行：`psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/leleat_substitutions.sql`，不要对生产库运行整套断言。
