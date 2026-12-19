from pathlib import Path
import psycopg2
from psycopg2.extras import Json
from uuid import uuid4
import os
from psycopg2.extensions import parse_dsn

dsn = os.environ["RTK_CONTACT_TEST_DSN"]
settings = parse_dsn(dsn)
if settings.get("host") != "127.0.0.1" or settings.get("dbname") != "rtk_contact_fixture":
    raise RuntimeError("The browser fixture requires the disposable local database")
db = psycopg2.connect(dsn)
db.autocommit=True
c=db.cursor()
c.execute('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE TABLE public.orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), discount_amount numeric, subtotal numeric, loyalty_settled boolean, loyalty_discount numeric, loyalty_points_redeem_pending integer, loyalty_points_earned_pending integer, loyalty_reward_applied boolean, loyalty_expected_balance integer, delivery_straight_line_miles numeric, delivery_route_miles numeric, customer_id uuid, delivery_fee numeric, preferred_time timestamp with time zone, asap_requested boolean, discount numeric, total numeric, notes text, order_type text, delivery_distance_source text, order_ref text, discount_code text, payment_preference text, communication_preference text, discount_label text, idempotency_key text); GRANT SELECT, INSERT ON orders TO anon; ALTER TABLE orders ENABLE ROW LEVEL SECURITY; CREATE POLICY website_select ON orders FOR SELECT TO anon USING(true); CREATE POLICY website_insert ON orders FOR INSERT TO anon WITH CHECK(true);')
c.execute((Path(__file__).resolve().parents[1] / 'sql/legacy-order-contact.sql').read_text())
c.execute((Path(__file__).resolve().parents[1] / 'sql/checkout-preferred-time-guard.sql').read_text())

from http.server import BaseHTTPRequestHandler, HTTPServer
import json

class Fixture(BaseHTTPRequestHandler):
    def reply(self, status, data):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())

    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        try:
            c.execute("SET ROLE anon")
            c.execute("select submit_legacy_order_with_contact(%s,%s,%s)", (
                Json(payload["order_data"]), Json(payload["contact_data"]), payload["checkout_id"]
            ))
            self.reply(200, {"data": c.fetchone()[0], "error": None})
        except psycopg2.Error as error:
            self.reply(400, {"data": None, "error": {"message": error.diag.message_primary}})
        finally:
            c.execute("RESET ROLE")

    def do_GET(self):
        c.execute("select row_to_json(x) from (select oc.*,o.customer_id from order_contacts oc join orders o on o.id=oc.order_id order by captured_at) x")
        self.reply(200, {"contacts": [row[0] for row in c.fetchall()]})

HTTPServer(("127.0.0.1", 55508), Fixture).serve_forever()
