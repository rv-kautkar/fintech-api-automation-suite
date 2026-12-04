import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, renderHtmlSummary, SLA_THRESHOLDS } from './config/thresholds.js';

export const options = {
  stages: [
    { duration: '10s', target: 10 },
    { duration: '20s', target: 25 },
    { duration: '10s', target: 0 },
  ],
  thresholds: SLA_THRESHOLDS,
};

export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: 'aarav@finpay.test', password: 'FinPay@2026!' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  check(loginRes, { 'setup login 200': (r) => r.status === 200 });
  const token = loginRes.json('accessToken');

  // Fund test wallet upfront so sustained load traffic never runs out of balance
  const fundRes = http.post(
    `${BASE_URL}/api/v1/wallets/wlt-aarav-01/reset-balance`,
    JSON.stringify({ balance: 1000000 }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    }
  );
  check(fundRes, { 'wallet funded for load run': (r) => r.status === 200 });

  return { token };
}

export default function (data) {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${data.token}`,
  };

  const transferRes = http.post(
    `${BASE_URL}/api/v1/transfers`,
    JSON.stringify({
      fromWalletId: 'wlt-aarav-01',
      toWalletId: 'wlt-merch-01',
      amount: 1.5,
      currency: 'INR',
      category: 'MERCHANT',
      referenceNote: `Load tx vu${__VU}-iter${__ITER}`,
    }),
    { headers }
  );

  check(transferRes, {
    'transfer created 201': (r) => r.status === 201,
    'tx id returned': (r) => Boolean(r.json('id')),
  });

  const txId = transferRes.json('id');
  if (txId) {
    const receiptRes = http.get(`${BASE_URL}/api/v1/transactions/${txId}`, { headers });
    check(receiptRes, { 'receipt fetched 200': (r) => r.status === 200 });
  }

  sleep(0.3);
}

export function handleSummary(data) {
  return {
    'reports/k6-load-summary.html': renderHtmlSummary('FinPay Transfers API Load Test', data),
    stdout: `\n[k6 Load] reqs=${data.metrics.http_reqs.values.count} p95=${data.metrics.http_req_duration.values['p(95)'].toFixed(2)}ms errRate=${(data.metrics.http_req_failed.values.rate * 100).toFixed(2)}%\n`,
  };
}
