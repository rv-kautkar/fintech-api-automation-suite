import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, SLA_THRESHOLDS } from './config/thresholds.js';

export const options = {
  vus: 2,
  duration: '10s',
  thresholds: SLA_THRESHOLDS,
};

export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: 'aarav@finpay.test', password: 'FinPay@2026!' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  check(loginRes, { 'setup login 200': (r) => r.status === 200 });
  return { token: loginRes.json('accessToken') };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };

  const healthRes = http.get(`${BASE_URL}/health`);
  check(healthRes, { 'health 200': (r) => r.status === 200 });

  const walletRes = http.get(`${BASE_URL}/api/v1/wallets/wlt-aarav-01`, { headers });
  check(walletRes, { 'wallet balance 200': (r) => r.status === 200 });

  const txRes = http.get(`${BASE_URL}/api/v1/transactions?page=1&limit=10`, { headers });
  check(txRes, { 'transactions list 200': (r) => r.status === 200 });

  sleep(0.5);
}
