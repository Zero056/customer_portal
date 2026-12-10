app_name = "customer_portal"
app_title = "Customer Portal"
app_publisher = "Hazem"
app_description = "Standalone customer portal that connects to a remote Support Hub over a signed API"
app_email = "hazemsharaf56@gmail.com"
app_license = "mit"

# This app is installed on the customer's server. It must NEVER depend on the
# vendor-side Support Hub app, and it must never store support data locally.
required_apps = ["frappe"]

after_install = "customer_portal.install.after_install"
before_install = "customer_portal.install.before_install"

# Portal pages are plain website pages under www/portal/. No Desk bundle is loaded.
# Keep the website surface limited to this app's routes.
website_route_rules = []

# Logo chosen in Customer Portal Settings.
doc_events = {"Customer Portal Settings": {"validate": "customer_portal.brand.check_logo_files"}}
