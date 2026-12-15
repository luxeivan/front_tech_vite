import React, { useMemo } from "react";
import { Card, Skeleton, Typography } from "antd";

import Sparkline7 from "./Sparkline7"; // SVG-график 7-дневной динамики.
import { buildDailyStats, buildDays7 } from "../js/dinamica.utils";

const { Text } = Typography;

// Данные приходят с DashboardV2Page (общий rows7d) — свой fetch/EventSource тут не нужен,
// иначе виджеты считаются по разным снимкам и цифры расходятся.
export default function Dinamica7Days({ rows7d = [], loading = false, error = null }) {
  const days7 = useMemo(() => buildDays7(), []);
  const daily = useMemo(() => buildDailyStats(rows7d, days7), [rows7d, days7]);

  return (
    <Card
      style={{ borderRadius: 20, marginBottom: 8 }}
      title={<div style={{ fontWeight: 700, color: "#1575bc" }}>Динамика ТН за 7 дней (все события)</div>}
      styles={{ body: { padding: 10 } }}
    >
      {loading && <Skeleton active paragraph={{ rows: 3 }} />}
      {!loading && !error && <Sparkline7 points={daily} />}
      {error && (
        <Text type="danger" style={{ display: "block" }}>
          {error}
        </Text>
      )}
    </Card>
  );
}
