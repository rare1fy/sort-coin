# 游戏发布

本项目的游戏改动默认发布到线上，除非用户明确要求暂不发布。
运行 `npm run check`，通过后只提交本次改动，正常推送至 `origin/main`，由 `Publish game` 工作流发布到 GitHub Pages。
跟进部署结果，确认线上页面已更新后再报告发布成功。
