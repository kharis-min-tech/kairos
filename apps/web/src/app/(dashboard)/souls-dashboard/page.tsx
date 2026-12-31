'use client';

import { useCallback, useEffect, useState } from 'react';
import { useApi } from '@/lib/api-client';
import { UnifiedDashboard } from '@/components/dashboard/unified-dashboard';
import type { SoulDrillDownFilters, FollowUpDrillDownFilters } from '@/components/dashboard/unified-dashboard';
import type { DashboardOverview, DashboardAnalytics, FollowUpOverviewData, PaginatedDashboardData, DashboardSoul, DashboardFollowUp } from '@/components/dashboard/types';
import { Loader2 } from 'lucide-react';

/** How many follow-ups the "Recent Follow-ups" panel shows. */
const RECENT_FOLLOW_UPS = 10;

export default function SoulsDashboardPage() {
  const api = useApi();
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [followUpOverview, setFollowUpOverview] = useState<FollowUpOverviewData | null>(null);
  const [recentFollowUps, setRecentFollowUps] = useState<DashboardFollowUp[]>([]);
  const [dateFrom, setDateFrom] = useState<string | null>(null);
  const [dateTo, setDateTo] = useState<string | null>(null);
  const [programId, setProgramId] = useState<string | null>(null);
  const [programs, setPrograms] = useState<Array<{ id: string; programName: string }>>([]);

  // Load outreach programs for the filter dropdown (once on mount).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.outreach.programs.list({ page: 1, limit: 200 });
        if (cancelled) return;
        if (res.success && res.data) {
          const items = (res.data.data ?? []) as Array<{ id: string; programName: string }>;
          setPrograms(items.map((p) => ({ id: p.id, programName: p.programName })));
        }
      } catch {
        // silent — programs filter falls back to empty list
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  const loadDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      const baseParams: { dateFrom?: string; dateTo?: string; programId?: string } = {};
      if (dateFrom && dateTo) {
        baseParams.dateFrom = dateFrom;
        baseParams.dateTo = dateTo;
      }
      if (programId) {
        baseParams.programId = programId;
      }
      const hasParams = Object.keys(baseParams).length > 0;
      const params = hasParams ? baseParams : undefined;
      // The cards and charts are all server-side aggregates, so the page needs
      // no soul rows on load. It used to ask for 1000 souls and 1000 follow-ups
      // just to filter them in the browser for the drill-down dialogs, which
      // dropped everything past the thousandth row and cost a 1000-row query
      // on every date-range change. The dialogs now ask for their own page.
      const [overviewRes, analyticsRes, followUpRes, recentRes] = await Promise.all([
        api.dashboard.overview(params),
        api.dashboard.analytics(params),
        api.dashboard.followUpsOverview(params),
        api.dashboard.followUps({ limit: RECENT_FOLLOW_UPS, ...baseParams }),
      ]);

      if (overviewRes.success) {
        setOverview(overviewRes.data);
      }
      if (analyticsRes.success) {
        setAnalytics(analyticsRes.data);
      }
      if (followUpRes.success) {
        setFollowUpOverview(followUpRes.data);
      }
      if (recentRes.success && recentRes.data) {
        setRecentFollowUps((recentRes.data.data ?? []) as DashboardFollowUp[]);
      }
    } catch {
      // errors surface to the user via the UnifiedDashboard's own empty/loading states
    } finally {
      setLoading(false);
    }
  }, [api, dateFrom, dateTo, programId]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const dateParams = useCallback((): { dateFrom?: string; dateTo?: string; programId?: string } => {
    const out: { dateFrom?: string; dateTo?: string; programId?: string } = {};
    if (dateFrom && dateTo) {
      out.dateFrom = dateFrom;
      out.dateTo = dateTo;
    }
    if (programId) out.programId = programId;
    return out;
  }, [dateFrom, dateTo, programId]);

  const loadSouls = useCallback(
    async (filters: SoulDrillDownFilters, page: number, limit: number) => {
      const res = await api.dashboard.souls({ ...filters, page, limit, ...dateParams() });
      if (!res.success || !res.data) return null;
      return res.data as PaginatedDashboardData<DashboardSoul>;
    },
    [api, dateParams],
  );

  const loadFollowUps = useCallback(
    async (filters: FollowUpDrillDownFilters, page: number, limit: number) => {
      const res = await api.dashboard.followUps({ ...filters, page, limit, ...dateParams() });
      if (!res.success || !res.data) return null;
      return res.data as PaginatedDashboardData<DashboardFollowUp>;
    },
    [api, dateParams],
  );

  const handleDateRangeChange = useCallback((from: string | null, to: string | null) => {
    setDateFrom(from);
    setDateTo(to);
  }, []);

  const handleProgramChange = useCallback((id: string | null) => {
    setProgramId(id);
  }, []);

  if (loading && !overview) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="text-center space-y-4">
          <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
          <p className="text-muted-foreground">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <UnifiedDashboard
      overview={overview}
      analytics={analytics}
      followUpOverview={followUpOverview}
      recentFollowUps={recentFollowUps}
      loadSouls={loadSouls}
      loadFollowUps={loadFollowUps}
      onRefresh={loadDashboardData}
      dateFrom={dateFrom}
      dateTo={dateTo}
      onDateRangeChange={handleDateRangeChange}
      programId={programId}
      onProgramChange={handleProgramChange}
      programs={programs}
      isRefreshing={loading}
    />
  );
}
