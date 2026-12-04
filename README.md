# Motus deployment timelines dashboard

Website: https://mavara2007.github.io/motus-dashboard/

How it updates
1. Every morning at 6:00 a Windows scheduled task on the lab computer (`update_github_dashboard.ps1`)
   copies new pipeline outputs and tower photos from the shared drive (U:) into `inputs/` and pushes them here.
2. Each push starts the "Build and publish dashboard" workflow (Actions tab), which runs `build/build.py`
   and publishes the result to GitHub Pages. You can also rerun it by hand from the Actions tab.

Folders
- `inputs/`  pipeline outputs (`MOTUS Timelines/`) and shrunk tower photos (`photos/`, `photos.csv`) from U:
- `data/`    Motus-side data: stations, tags, deployments, antenna activity, field visits, base map.
  These change only when motus_inventory.R / the metadata workbooks are re-run and Claude rebuilds them.
- `build/build.py`  turns inputs + data into the website (`_site/`, not stored here)
- `site/`    page template and scripts

A new station's pipeline outputs appear once its file-name pattern is listed in `MAP` near the top of `build/build.py`.
