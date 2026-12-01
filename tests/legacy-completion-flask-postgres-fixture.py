"""Isolated cross-service fixture for atomic LEGACY completion."""

import os
import sys
from pathlib import Path
from urllib.parse import urlparse

import psycopg2
from flask import Flask, jsonify, request

BACKEND = Path(__file__).resolve().parents[1] / "backend"

sys.path.insert(0, str(BACKEND))
sys.path.insert(0, str(BACKEND / "tests"))

DSN = os.environ["LEGACY_TEST_POSTGRES_DSN"]
target = urlparse(DSN)

if (
    target.hostname not in ("localhost", "127.0.0.1")
    or target.path != "/legacy_test"
    or target.username != "legacy_test"
    or target.port != 5432
):
    raise RuntimeError("Refusing non-test database")

from test_legacy_payment_restricted_role import (
    RestrictedPaymentRoleTests,
)
from master_wok_routes import register_master_wok_routes

RestrictedPaymentRoleTests.setUpClass()


class Gateway:
    def enabled(self):
        return False


def payment_connection():
    return psycopg2.connect(
        host="localhost",
        port=5432,
        dbname="legacy_test",
        user="rtk_legacy_payment_login",
        password="isolated_test_only",
    )


def create_app(completion_enabled=True):
    app = Flask(__name__)

    environ = {
        "LEGACY_PAYMENT_RECORDING": "enabled",
        "MASTER_WOK_REVIEW_ADMIN_SECRET": "s" * 40,
        "RTK_PROXY_SECRET": "p" * 40,
    }

    if completion_enabled:
        environ["LEGACY_PAYMENT_COMPLETION"] = "enabled"

    register_master_wok_routes(
        app,
        environ,
        lambda response: response,
        lambda *args, **kwargs: None,
        gateway=Gateway(),
        legacy_payment_connection_factory=payment_connection,
    )

    return app


app = create_app(
    completion_enabled=(
        os.environ.get("FIXTURE_COMPLETION_ENABLED", "enabled")
        == "enabled"
    )
)

fixtures = {}


@app.get("/fixture-health")
def health():
    return jsonify({"ok": True})


@app.post("/fixture-order")
def create_order():
    options = request.get_json() or {}

    case = RestrictedPaymentRoleTests(
        "test_combined_payment_completion_and_replay"
    )

    case.setUp()

    try:
        case.prepare_completion(
            status=options.get("status", "accepted"),
            matched=options.get("matched", True),
        )

        fixtures[case.order_id] = case

        return jsonify(case.payload())
    finally:
        case.tearDown()


@app.get("/fixture-state/<order_id>")
def order_state(order_id):
    case = fixtures.get(order_id)

    if case is None:
        return jsonify({"error": "Unknown fixture order"}), 404

    order, balance, payments, events = case.completion_state()

    return jsonify({
        "status": order[0],
        "paid": order[1],
        "loyaltySettled": order[2],
        "pointsBalance": balance[0],
        "lifetimePoints": balance[1],
        "payments": payments,
        "events": events,
    })


@app.post("/fixture-audit-failure")
def audit_failure():
    enabled = (request.get_json() or {}).get("enabled") is True

    with RestrictedPaymentRoleTests.admin:
        with RestrictedPaymentRoleTests.admin.cursor() as cur:
            if enabled:
                cur.execute("""
                    ALTER TABLE public.order_payment_events
                    ADD CONSTRAINT fixture_reject_audit
                    CHECK (false) NOT VALID
                """)
            else:
                cur.execute("""
                    ALTER TABLE public.order_payment_events
                    DROP CONSTRAINT IF EXISTS fixture_reject_audit
                """)

    return jsonify({"ok": True})


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=18767,
        use_reloader=False,
        threaded=False,
    )
