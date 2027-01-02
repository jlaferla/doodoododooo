#!/usr/bin/env python3
"""
FX Ping – Weekly GA Report (GitHub Actions version)
Reads config from environment variables set by the Actions workflow.
"""

import os, json, smtplib, ssl
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from datetime import datetime, timedelta

from google.analytics.data_v1beta import BetaAnalyticsDataClient
from google.analytics.data_v1beta.types import (
    DateRange, Dimension, Metric, RunReportRequest,
    FilterExpression, Filter, OrderBy
)
from google.oauth2 import service_account

# ── Config from environment ───────────────────────────────────────────────────

PROPERTY_ID    = os.environ['GA_PROPERTY_ID']
CREDS_PATH     = os.environ['GA_CREDS_PATH']
REPORT_EMAIL   = os.environ['REPORT_EMAIL']  # sends the report and receives it
GMAIL_APP_PASS = os.environ['GMAIL_APP_PASSWORD']
HOSTNAME       = 'fxping.co'

# ── Date range ────────────────────────────────────────────────────────────────

today      = datetime.now()
end_dt     = today - timedelta(days=1)
start_dt   = today - timedelta(days=7)
end_date   = end_dt.strftime('%Y-%m-%d')
start_date = start_dt.strftime('%Y-%m-%d')
date_label = f"{start_dt.strftime('%d %b')} – {end_dt.strftime('%d %b %Y')}"

# ── GA client ─────────────────────────────────────────────────────────────────

credentials = service_account.Credentials.from_service_account_file(
    CREDS_PATH,
    scopes=['https://www.googleapis.com/auth/analytics.readonly']
)
client = BetaAnalyticsDataClient(credentials=credentials)

host_filter = FilterExpression(
    filter=Filter(
        field_name='hostName',
        string_filter=Filter.StringFilter(
            match_type=Filter.StringFilter.MatchType.CONTAINS,
            value=HOSTNAME
        )
    )
)

prop = f'properties/{PROPERTY_ID}'
dr   = [DateRange(start_date=start_date, end_date=end_date)]

# ── Queries ───────────────────────────────────────────────────────────────────

ov_resp = client.run_report(RunReportRequest(
    property=prop, date_ranges=dr,
    metrics=[
        Metric(name='sessions'),
        Metric(name='totalUsers'),
        Metric(name='newUsers'),
        Metric(name='screenPageViews'),
        Metric(name='bounceRate'),
        Metric(name='averageSessionDuration'),
    ],
    dimension_filter=host_filter
))

pages_resp = client.run_report(RunReportRequest(
    property=prop, date_ranges=dr,
    dimensions=[Dimension(name='pagePath'), Dimension(name='pageTitle')],
    metrics=[Metric(name='screenPageViews'), Metric(name='totalUsers')],
    dimension_filter=host_filter,
    order_bys=[OrderBy(metric=OrderBy.MetricOrderBy(metric_name='screenPageViews'), desc=True)],
    limit=10
))

dev_resp = client.run_report(RunReportRequest(
    property=prop, date_ranges=dr,
    dimensions=[Dimension(name='deviceCategory')],
    metrics=[Metric(name='sessions')],
    dimension_filter=host_filter
))

geo_resp = client.run_report(RunReportRequest(
    property=prop, date_ranges=dr,
    dimensions=[Dimension(name='country')],
    metrics=[Metric(name='sessions')],
    dimension_filter=host_filter,
    order_bys=[OrderBy(metric=OrderBy.MetricOrderBy(metric_name='sessions'), desc=True)],
    limit=5
))

# ── Parse ─────────────────────────────────────────────────────────────────────

ov = ov_resp.rows[0] if ov_resp.rows else None
sessions        = int(float(ov.metric_values[0].value)) if ov else 0
total_users     = int(float(ov.metric_values[1].value)) if ov else 0
new_users       = int(float(ov.metric_values[2].value)) if ov else 0
page_views      = int(float(ov.metric_values[3].value)) if ov else 0
bounce_rate     = float(ov.metric_values[4].value) * 100 if ov else 0
avg_duration    = float(ov.metric_values[5].value) if ov else 0
returning_users = total_users - new_users
avg_mins        = int(avg_duration // 60)
avg_secs        = int(avg_duration % 60)

top_pages = [
    {
        'path':  r.dimension_values[0].value,
        'title': r.dimension_values[1].value,
        'views': int(float(r.metric_values[0].value)),
        'users': int(float(r.metric_values[1].value)),
    }
    for r in pages_resp.rows
]

devices     = {r.dimension_values[0].value: int(float(r.metric_values[0].value)) for r in dev_resp.rows}
total_s     = max(sum(devices.values()), 1)
mobile_pct  = round(devices.get('mobile',  0) / total_s * 100)
desktop_pct = round(devices.get('desktop', 0) / total_s * 100)
tablet_pct  = round(devices.get('tablet',  0) / total_s * 100)

top_countries = [
    {'country': r.dimension_values[0].value, 'sessions': int(float(r.metric_values[0].value))}
    for r in geo_resp.rows
]

# ── HTML ──────────────────────────────────────────────────────────────────────

def bar(pct, colour):
    return (f'<div style="background:#e2e8f0;border-radius:4px;height:6px;">'
            f'<div style="background:{colour};border-radius:4px;height:6px;width:{pct}%;"></div>'
            f'</div>')

pages_html = ''.join(
    f'<tr>'
    f'<td style="padding:10px 16px;border-bottom:1px solid #f1f5f9;color:#334155;font-size:13px;font-family:monospace;">{p["path"]}</td>'
    f'<td style="padding:10px 16px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:13px;font-weight:600;color:#0f172a;">{p["views"]:,}</td>'
    f'<td style="padding:10px 16px;border-bottom:1px solid #f1f5f9;text-align:right;font-size:13px;color:#64748b;">{p["users"]:,}</td>'
    f'</tr>'
    for p in top_pages
)

countries_html = ''.join(
    f'<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;font-size:13px;">'
    f'<span style="color:#334155;">{c["country"]}</span>'
    f'<span style="font-weight:600;color:#0f172a;">{c["sessions"]:,}</span>'
    f'</div>'
    for c in top_countries
)

html = f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 16px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<div style="max-width:600px;margin:0 auto;">

  <div style="background:#0f172a;border-radius:16px 16px 0 0;padding:28px 32px;">
    <div style="font-size:11px;font-weight:600;color:#38bdf8;text-transform:uppercase;letter-spacing:2px;margin-bottom:8px;">FX Ping Analytics</div>
    <div style="font-size:22px;font-weight:800;color:#fff;letter-spacing:-0.5px;">Weekly Report</div>
    <div style="color:#64748b;font-size:13px;margin-top:6px;">{date_label}</div>
  </div>

  <div style="background:#fff;padding:28px 32px 20px;">
    <table style="width:100%;border-collapse:collapse;">
      <tr>
        <td style="width:33%;padding-right:8px;">
          <div style="background:#f8fafc;border-radius:12px;padding:18px;text-align:center;">
            <div style="font-size:30px;font-weight:800;color:#0f172a;">{page_views:,}</div>
            <div style="font-size:10px;color:#94a3b8;margin-top:4px;text-transform:uppercase;letter-spacing:1px;">Page Views</div>
          </div>
        </td>
        <td style="width:33%;padding:0 4px;">
          <div style="background:#f8fafc;border-radius:12px;padding:18px;text-align:center;">
            <div style="font-size:30px;font-weight:800;color:#0f172a;">{sessions:,}</div>
            <div style="font-size:10px;color:#94a3b8;margin-top:4px;text-transform:uppercase;letter-spacing:1px;">Sessions</div>
          </div>
        </td>
        <td style="width:33%;padding-left:8px;">
          <div style="background:#f8fafc;border-radius:12px;padding:18px;text-align:center;">
            <div style="font-size:30px;font-weight:800;color:#0f172a;">{total_users:,}</div>
            <div style="font-size:10px;color:#94a3b8;margin-top:4px;text-transform:uppercase;letter-spacing:1px;">Users</div>
          </div>
        </td>
      </tr>
    </table>

    <table style="width:100%;border-collapse:collapse;margin-top:12px;">
      <tr>
        <td style="padding-right:8px;width:50%;">
          <div style="background:#f8fafc;border-radius:12px;padding:18px;">
            <div style="font-size:10px;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;">Users</div>
            <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
              <span style="font-size:13px;color:#334155;">🟢 New</span>
              <span style="font-size:13px;font-weight:700;color:#16a34a;">{new_users:,}</span>
            </div>
            <div style="display:flex;justify-content:space-between;">
              <span style="font-size:13px;color:#334155;">🔵 Returning</span>
              <span style="font-size:13px;font-weight:700;color:#2563eb;">{returning_users:,}</span>
            </div>
          </div>
        </td>
        <td style="padding-left:8px;width:50%;">
          <div style="background:#f8fafc;border-radius:12px;padding:18px;">
            <div style="font-size:10px;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;">Engagement</div>
            <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
              <span style="font-size:13px;color:#334155;">⏱ Avg session</span>
              <span style="font-size:13px;font-weight:700;color:#7c3aed;">{avg_mins}m {avg_secs:02d}s</span>
            </div>
            <div style="display:flex;justify-content:space-between;">
              <span style="font-size:13px;color:#334155;">↩ Bounce rate</span>
              <span style="font-size:13px;font-weight:700;color:#dc2626;">{bounce_rate:.1f}%</span>
            </div>
          </div>
        </td>
      </tr>
    </table>
  </div>

  <div style="background:#fff;padding:0 32px 24px;border-top:1px solid #f1f5f9;">
    <div style="font-size:10px;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-bottom:14px;">Device Split</div>
    <div style="margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
        <span style="color:#334155;">📱 Mobile</span><span style="font-weight:600;">{mobile_pct}%</span>
      </div>
      {bar(mobile_pct, '#3b82f6')}
    </div>
    <div style="margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
        <span style="color:#334155;">🖥 Desktop</span><span style="font-weight:600;">{desktop_pct}%</span>
      </div>
      {bar(desktop_pct, '#8b5cf6')}
    </div>
    <div>
      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
        <span style="color:#334155;">📋 Tablet</span><span style="font-weight:600;">{tablet_pct}%</span>
      </div>
      {bar(tablet_pct, '#10b981')}
    </div>
  </div>

  <div style="background:#fff;padding:0 32px 28px;border-top:1px solid #f1f5f9;">
    <div style="font-size:10px;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-bottom:14px;">Top Pages</div>
    <table style="width:100%;border-collapse:collapse;">
      <thead>
        <tr style="background:#f8fafc;">
          <th style="padding:8px 16px;text-align:left;font-size:10px;color:#94a3b8;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Path</th>
          <th style="padding:8px 16px;text-align:right;font-size:10px;color:#94a3b8;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Views</th>
          <th style="padding:8px 16px;text-align:right;font-size:10px;color:#94a3b8;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">Users</th>
        </tr>
      </thead>
      <tbody>{pages_html}</tbody>
    </table>
  </div>

  <div style="background:#fff;padding:0 32px 28px;border-top:1px solid #f1f5f9;">
    <div style="font-size:10px;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-bottom:14px;">Top Countries</div>
    {countries_html}
  </div>

  <div style="background:#0f172a;border-radius:0 0 16px 16px;padding:18px 32px;text-align:center;">
    <div style="font-size:11px;color:#475569;">fxping.co · Auto-generated every Monday · Google Analytics</div>
  </div>

</div>
</body>
</html>"""

# ── Send ──────────────────────────────────────────────────────────────────────

msg = MIMEMultipart('alternative')
msg['Subject'] = f'FX Ping · Weekly Analytics · {date_label}'
msg['From']    = REPORT_EMAIL
msg['To']      = REPORT_EMAIL
msg.attach(MIMEText(html, 'html'))

with smtplib.SMTP('smtp.gmail.com', 587) as srv:
    srv.ehlo()
    srv.starttls(context=ssl.create_default_context())
    srv.login(REPORT_EMAIL, GMAIL_APP_PASS)
    srv.send_message(msg)

print(f"✅  Report sent: {date_label}")
