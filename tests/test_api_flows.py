import os
import tempfile
import unittest
from unittest.mock import patch

import tests.test_owner_bootstrap  # noqa: F401 - initializes isolated JP_DATA_DIR/JP_CONFIG before importing app
import app as hub


class ApiFlowTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="hub-api-test-")
        self._db_path = os.path.join(self._tmp.name, "hub.db")
        self._orig_db = hub.DB_PATH
        hub.DB_PATH = self._db_path
        hub._failures.clear()
        hub._rates.clear()
        hub.init_db()
        self.client = hub.app.test_client()

    def tearDown(self):
        hub.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def _create_first_admin_via_email_otp(self, email="owner@example.com", username="admin1"):
        captured = {}

        def fake_send(to, subject, text):
            captured["code"] = text.split("is ")[1].split(".")[0]

        with patch.dict(
            os.environ,
            {
                "JP_ADMIN_EMAIL": email,
                "JP_ADMIN_PHONE": "",
                "JP_BREVO_API_KEY": "test-key",
                "JP_MAIL_FROM": "noreply@example.com",
            },
        ), patch.object(hub, "send_email", side_effect=fake_send):
            r = self.client.post("/api/email-otp/send", json={"email": email})
            self.assertEqual(r.status_code, 200)
            r = self.client.post("/api/signup/verify", json={"email": email, "email_otp": captured["code"]})
            self.assertEqual(r.status_code, 200)
            ptoken = r.get_json()["ptoken"]
            r = self.client.post(
                "/api/signup/create",
                json={
                    "ptoken": ptoken,
                    "username": username,
                    "password": "Password123",
                    "confirm_password": "Password123",
                },
            )
            self.assertEqual(r.status_code, 201)

    def test_create_user_reports_duplicate_email_and_phone(self):
        self._create_first_admin_via_email_otp()
        r = self.client.post("/api/login", json={"username": "admin1", "password": "Password123"})
        self.assertEqual(r.status_code, 200)

        r = self.client.post(
            "/api/users",
            json={
                "username": "user_dup_email",
                "password": "Password123",
                "role": "user",
                "email": "owner@example.com",
                "phone": "",
            },
        )
        self.assertEqual(r.status_code, 409)
        self.assertIn("email", r.get_json()["error"].lower())

        r = self.client.post(
            "/api/users",
            json={
                "username": "user2",
                "password": "Password123",
                "role": "user",
                "email": "user2@example.com",
                "phone": "9876543210",
            },
        )
        self.assertEqual(r.status_code, 201)

        r = self.client.post(
            "/api/users",
            json={
                "username": "user_dup_phone",
                "password": "Password123",
                "role": "user",
                "email": "",
                "phone": "9876543210",
            },
        )
        self.assertEqual(r.status_code, 409)
        self.assertIn("mobile", r.get_json()["error"].lower())

    def test_malformed_firebase_token_returns_a_validation_error(self):
        with patch.object(hub, "firebase_config", return_value={"projectId": "test-project"}):
            with self.assertRaisesRegex(hub.TokenError, "sign-in could not be read"):
                hub.verify_firebase_token("W10.W10.YQ")


if __name__ == "__main__":
    unittest.main()
