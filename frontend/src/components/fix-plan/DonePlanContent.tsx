import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useMemo } from 'react';
import type { FixPlanResponse, VulnerabilitySchema } from '../../api/generated/model';
import { NotPlannedTable } from './NotPlannedTable';
import { StepsTable } from './StepsTable';

export type PlanTab = 'steps' | 'manual' | 'analysis';

interface DonePlanContentProps {
  plan: NonNullable<FixPlanResponse['plan']>;
  findingsCount: number;
  advisoryMap: Map<string, VulnerabilitySchema>;
  activeTab: PlanTab;
  onTabChange: (tab: PlanTab) => void;
}

export function DonePlanContent({
  plan,
  findingsCount,
  advisoryMap,
  activeTab,
  onTabChange,
}: DonePlanContentProps) {
  const steps = plan.steps ?? [];
  const notPlanned = plan.not_planned ?? [];
  const warnings = plan.warnings ?? [];
  const summary = plan.summary;

  const manualFixes = useMemo(
    () => notPlanned.filter((n) => Boolean(n.target || n.next_major)),
    [notPlanned],
  );
  const needsAnalysis = useMemo(
    () => notPlanned.filter((n) => !n.target && !n.next_major),
    [notPlanned],
  );

  const effectiveTab: PlanTab = useMemo(() => {
    if (activeTab === 'steps' && steps.length === 0) {
      if (manualFixes.length > 0) return 'manual';
      if (needsAnalysis.length > 0) return 'analysis';
    }
    if (
      activeTab === 'manual' &&
      manualFixes.length === 0 &&
      needsAnalysis.length > 0 &&
      steps.length === 0
    ) {
      return 'analysis';
    }
    return activeTab;
  }, [activeTab, steps.length, manualFixes.length, needsAnalysis.length]);

  const trulyClean = steps.length === 0 && notPlanned.length === 0 && findingsCount === 0;

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          label="Automated (Renovate)"
          value={summary.steps ?? 0}
          subtext={`${summary.patch ?? 0} patch · ${summary.minor ?? 0} minor`}
          borderClass="border-t-emerald-600"
          valueClass="text-emerald-700"
        />
        <SummaryCard
          label="Manual Fix Available"
          value={manualFixes.length}
          subtext="image / major / transitive"
          borderClass="border-t-amber-500"
          valueClass="text-amber-700"
        />
        <SummaryCard
          label="Needs Analysis"
          value={needsAnalysis.length}
          subtext="no published safe fix"
          borderClass={needsAnalysis.length > 0 ? 'border-t-red-600' : 'border-t-zinc-300'}
          valueClass="text-red-700"
        />
        <SummaryCard
          label="Auto-Closed Advisories"
          value={summary.fixes ?? 0}
          subtext="verified via OSV"
          borderClass="border-t-teal-700"
          valueClass="text-teal-800"
        />
      </div>

      {/* Warnings */}
      {warnings.length > 0 ? (
        <div className="rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4 text-xs text-zinc-700">
          <div className="flex items-center gap-2 font-semibold text-zinc-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Plan Warnings ({warnings.length})
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-600">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Contextual Banner when no Renovate steps exist */}
      {trulyClean ? (
        <div className="flex items-center gap-3 rounded-md border border-zinc-200 border-l-4 border-l-emerald-600 bg-white p-5 text-sm text-zinc-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <div>
            <div className="text-xs font-semibold">No vulnerabilities to fix</div>
            <p className="mt-0.5 text-xs text-zinc-600">
              No vulnerable dependencies were found in this scan.
            </p>
          </div>
        </div>
      ) : steps.length === 0 ? (
        <div className="flex items-start gap-3 rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4 text-sm text-zinc-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <div className="text-xs font-semibold">
              No automated Renovate upgrades available — manual remediation required
            </div>
            <p className="mt-0.5 text-xs text-zinc-600">
              {notPlanned.length > 0 ? (
                <>
                  <strong className="text-zinc-900">{manualFixes.length}</strong> package(s) have a
                  known fix that must be applied manually (e.g., base image / runtime rebuild, major
                  upgrade, or transitive override), and{' '}
                  <strong className="text-zinc-900">{needsAnalysis.length}</strong> package(s) have
                  no published safe fix and require manual analysis or mitigation.
                </>
              ) : (
                <>
                  This scan reported <strong className="text-zinc-900">{findingsCount}</strong>{' '}
                  finding(s) that could not be mapped to automated Renovate manifest edits. Review
                  the Findings tab for full details.
                </>
              )}
            </p>
          </div>
        </div>
      ) : null}

      {/* Tabs & Tables */}
      {!trulyClean && (steps.length > 0 || notPlanned.length > 0) ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-5 border-b border-zinc-200">
            {(
              [
                { id: 'steps', label: `Automated Upgrades (${steps.length})` },
                { id: 'manual', label: `Manual Fix Available (${manualFixes.length})` },
                { id: 'analysis', label: `Needs Analysis / Patching (${needsAnalysis.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`border-b-2 pb-2.5 text-xs font-medium transition ${
                  effectiveTab === tab.id
                    ? 'border-zinc-900 text-zinc-900'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {effectiveTab === 'steps' ? (
            <StepsTable steps={steps} advisoryMap={advisoryMap} />
          ) : effectiveTab === 'manual' ? (
            <NotPlannedTable items={manualFixes} mode="manual" advisoryMap={advisoryMap} />
          ) : (
            <NotPlannedTable items={needsAnalysis} mode="analysis" advisoryMap={advisoryMap} />
          )}
        </div>
      ) : null}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  subtext,
  borderClass,
  valueClass,
}: {
  label: string;
  value: number;
  subtext: string;
  borderClass: string;
  valueClass: string;
}) {
  return (
    <div className={`rounded-md border border-zinc-200 border-t-2 bg-white p-3.5 ${borderClass}`}>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span
          className={`text-2xl font-semibold tabular-nums ${value > 0 ? valueClass : 'text-zinc-300'}`}
        >
          {value}
        </span>
        <span className="text-xs tabular-nums text-zinc-500">{subtext}</span>
      </div>
    </div>
  );
}
