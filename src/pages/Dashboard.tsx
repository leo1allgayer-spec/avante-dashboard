import { useState, useMemo } from "react";
import { collectionCalculator } from "@/lib/collectionCalculator";
import { useVendas } from "@/hooks/useVendas";
import { useFechamentosDiarios } from "@/hooks/useFechamentosDiarios";
import { motion } from "framer-motion";
import { useNavigate } from "react-router-dom";

import { useDateFilter } from "@/hooks/useDateFilter";
import { useDeleteMetrics } from "@/hooks/useMetrics";
import { useBusinessSummary } from "@/hooks/useBusinessSummary";
import { useSyncSheets } from "@/hooks/useSyncSheets";
import { useMetaAds } from "@/hooks/useMetaAds";
import { useSurveyResponseCount } from "@/hooks/useSurveyInsights";
import { useCrmMql } from "@/hooks/useCrmMql";
import { useMeetings } from "@/hooks/clients/useMeetings";
import { useMeetingMonthlyMetrics } from "@/hooks/clients/useMeetingMetrics";
import { defaultMeetingAnalytics, meetingAnalytics } from "@/lib/meetingAnalytics";
import { COURSE_PRODUCTS, SERVICE_CATEGORIES, SERVICE_OPTIONS, canonicalizeSaleCategory, isCourseCategory } from "@/constants/serviceCategories";
import DashboardLayout from "@/components/DashboardLayout";
import DateFilterBar from "@/components/DateFilterBar";

import MetricsForm from "@/components/MetricsForm";
import RevenueChart from "@/components/RevenueChart";
import LeadsPieChart from "@/components/charts/LeadsPieChart";
import CostBarChart from "@/components/charts/CostBarChart";
import LeadsFunnelChart from "@/components/charts/LeadsFunnelChart";
import PageTransition from "@/components/PageTransition";
import SurveyInsightsPanel from "@/components/SurveyInsightsPanel";
import CountUp from "react-countup";
import { TrendingUp, CalendarDays, Zap, Target, Users, UserCheck, DollarSign, Trash2, CalendarX2, RefreshCw, GraduationCap, ClipboardCheck, Loader2, Briefcase } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import MonthlyMetricsTimeline from "@/components/MonthlyMetricsTimeline";

const formatCurrency = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
const normalizeText = (value?: string | null) =>
  (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
const getSaleCategory = (sale: { servico?: string | null; produto?: string | null }) => {
  const raw = sale.servico || sale.produto || "";
  const normalized = normalizeText(raw);
  if (["gestao de trafego", "tráfego", "trafego"].includes(normalized)) return "Tráfego";
  if (["captacao/edicao de conteudo", "captacao", "captação", "captação/edição de conteúdo"].includes(normalized)) return "Captação";
  if (["desenvolvimento de site", "site"].includes(normalized)) return "Site";
  if (["crm/treinamento comercial", "crm", "assessoria 360"].includes(normalized)) return "CRM";
  if (["upsell", "mentoria meta ads"].includes(normalized)) return "Upsell";
  return raw;
};

const LOCAL_BUSINESS_SERVICES = new Set([
  "Gestão de Tráfego Pago - Meta Ads",
  "Gestão de Tráfego Pago - Google Ads",
]);
const OVERVIEW_SERVICE_CATEGORIES = [
  ...SERVICE_CATEGORIES.filter((category) => !LOCAL_BUSINESS_SERVICES.has(category)),
  "Negócio Local",
];
const getOverviewCategory = (value?: string | null) => {
  const category = canonicalizeSaleCategory(value);
  return LOCAL_BUSINESS_SERVICES.has(category) ? "Negócio Local" : category;
};

const getCollectedNet = (item: { valor_sinal?: number | null; valor_sinal_liquido?: number | null }) =>
  Number(item.valor_sinal_liquido ?? item.valor_sinal ?? 0);

const getReceivableInPeriod = (item: {
  data: string;
  previsao_entrada?: string | null;
  parcelas_datas?: string[] | null;
  valor_parcela?: number | null;
  valor_a_entrar?: number | null;
}, start: string, end: string) => {
  const parcelDates = Array.isArray(item.parcelas_datas) ? item.parcelas_datas : [];
  const parcelsInRange = parcelDates.filter((date) => date >= start && date <= end);
  if (parcelsInRange.length > 0 && Number(item.valor_parcela || 0) > 0) {
    return parcelsInRange.length * Number(item.valor_parcela || 0);
  }
  if (item.previsao_entrada && item.previsao_entrada >= start && item.previsao_entrada <= end) {
    return Number(item.valor_a_entrar || 0);
  }
  if (item.data >= start && item.data <= end && !item.previsao_entrada && parcelDates.length === 0) {
    return Number(item.valor_a_entrar || 0);
  }
  return 0;
};

const getFirstMetaAction = (actions: Array<{ action_type: string; value: string }> | undefined, types: string[]) => {
  for (const type of types) {
    const action = actions?.find((item) => item.action_type.toLowerCase() === type);
    if (action) return Number(action.value || 0);
  }
  return 0;
};

const getCampaignLeads = (actions?: Array<{ action_type: string; value: string }>) => getFirstMetaAction(actions, [
  "lead",
  "onsite_conversion.lead_grouped",
  "offsite_conversion.fb_pixel_lead",
  "offsite_complete_registration_add_meta_leads",
  "offsite_content_view_add_meta_leads",
]);

const getCampaignMql = (actions?: Array<{ action_type: string; value: string }>) => {
  const preferred = getFirstMetaAction(actions, [
    "onsite_conversion.messaging_conversation_started_7d",
    "onsite_conversion.total_messaging_connection",
    "onsite_conversion.messaging_first_reply",
  ]);
  if (preferred > 0) return preferred;
  return (actions || []).reduce((total, action) => {
    const type = action.action_type.toLowerCase();
    return type.includes("conversation_started") || type.includes("whatsapp") ? total + Number(action.value || 0) : total;
  }, 0);
};

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.06 } },
};
const item = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: "easeOut" as const } },
};

const Dashboard = () => {
  const { data: allCollectionSales = [] } = useVendas();
  const { data: allCollectionClosings = [] } = useFechamentosDiarios();
  const navigate = useNavigate();
  const openMonthlyReceivables = () => navigate("/vendas?status=pendente&escopo=todos#a-receber");
  const filter = useDateFilter();
  const meetingMonth = filter.range.start.slice(0, 7);
  const { meetings, loading: meetingsLoading } = useMeetings();
  const { data: meetingMetrics, isLoading: meetingMetricsLoading } = useMeetingMonthlyMetrics(meetingMonth);
  const meetingRates = useMemo(() => {
    const settings = { ...defaultMeetingAnalytics, ...meetingMetrics?.analytics };
    return meetingAnalytics(meetings, meetingMonth, settings, {
      meetings_scheduled: meetingMetrics?.meetings_scheduled || 0,
      meetings_held: meetingMetrics?.meetings_held || 0,
    });
  }, [meetings, meetingMonth, meetingMetrics]);
  // Force month mode - no day/week switching on Visão Geral
  const summary = useBusinessSummary(filter);
  const {
    today,
    monthData,
    vendasData,
    fechamentosMes,
    vendasTotal,
    totalAds,
    cursosFeitos,
    coletadoMes,
    aReceberMes,
    metaMensal,
    superMetaMensal,
    daysWithData,
    convRate,
  } = summary;
  const [roasFilter, setRoasFilter] = useState<string[]>(["geral"]);
  const deleteMetrics = useDeleteMetrics();
  const syncSheets = useSyncSheets();
  const { toast } = useToast();
  const [historyOpen, setHistoryOpen] = useState(false);
  const metaAdsFilters = useMemo(() => ({
    datePreset: "custom" as const,
    since: filter.range.start,
    until: filter.range.end,
  }), [filter.range.start, filter.range.end]);
  const { data: metaAdsMonth } = useMetaAds(metaAdsFilters);
  const { data: crmMql } = useCrmMql(filter.range.start, filter.range.end);
  const { data: completedCourses = 0 } = useSurveyResponseCount(filter.range.start, filter.range.end);
  const selectedMonthAds = useMemo(() => {
    const dailyInsights = metaAdsMonth?.dailyInsights || [];
    if (dailyInsights.length > 0) {
      return dailyInsights.reduce((total, day) => total + Number(day.spend || 0), 0);
    }
    return totalAds;
  }, [metaAdsMonth, totalAds]);
  const campaignActionRows = useMemo(() => {
    if ((metaAdsMonth?.campaignInsights || []).length > 0) return metaAdsMonth!.campaignInsights;
    return metaAdsMonth?.dailyInsights || [];
  }, [metaAdsMonth]);
  const campaignMetaLeads = useMemo(
    () => campaignActionRows.reduce((total, row) => total + getCampaignLeads(row.actions), 0),
    [campaignActionRows],
  );
  const metaConversations = useMemo(
    () => campaignActionRows.reduce((total, row) => total + getCampaignMql(row.actions), 0),
    [campaignActionRows],
  );
  const campaignLeads = campaignMetaLeads + metaConversations;
  const qualifiedMql = Number(crmMql?.total || 0);
  const crmReportLeads = crmMql?.crmReportLeads;
  const eligibleCampaignSpend = useMemo(() => {
    const eligibleObjectives = new Set(["OUTCOME_ENGAGEMENT", "OUTCOME_SALES", "OUTCOME_LEADS"]);
    const eligibleIds = new Set(
      (metaAdsMonth?.campaigns || [])
        .filter((campaign) => eligibleObjectives.has(campaign.objective.toUpperCase()))
        .map((campaign) => campaign.id),
    );
    return (metaAdsMonth?.campaignInsights || [])
      .filter((campaign) => eligibleIds.has(campaign.campaign_id))
      .reduce((total, campaign) => total + Number(campaign.spend || 0), 0);
  }, [metaAdsMonth]);
  const currentCpl = campaignLeads > 0 ? eligibleCampaignSpend / campaignLeads : 0;
  const currentCplMql = qualifiedMql > 0 ? eligibleCampaignSpend / qualifiedMql : 0;
  const registeredVendas = useMemo(
    () => vendasData.filter((venda) => normalizeText(venda.status) !== "cancelada"),
    [vendasData],
  );
  const registeredVendasTotal = useMemo(
    () => registeredVendas.reduce((total, venda) => total + Number(venda.valor || 0), 0),
    [registeredVendas],
  );
  const registeredVendasComissao = useMemo(
    () => registeredVendas.reduce((total, venda) => total + Number(venda.comissao || 0), 0),
    [registeredVendas],
  );

  const salesFinancialGroups = useMemo(() => {
    const groups = new Map<string, {
      total: number;
      data: string;
      cliente: string;
      vendedor: string;
      categories: Set<string>;
    }>();
    for (const venda of registeredVendas) {
      const key = [venda.data, normalizeText(venda.cliente), normalizeText(venda.vendedor)].join("|");
      const current = groups.get(key) || {
        total: 0,
        data: venda.data,
        cliente: venda.cliente,
        vendedor: venda.vendedor,
        categories: new Set<string>(),
      };
      current.total += Number(venda.valor || 0);
      current.categories.add(normalizeText(canonicalizeSaleCategory(venda.servico || venda.produto)));
      groups.set(key, current);
    }

    return Array.from(groups.values()).map((group) => {
      const related = fechamentosMes.filter((item) =>
        normalizeText(item.status) !== "cancelado" &&
        normalizeText(item.cliente) === normalizeText(group.cliente) &&
        normalizeText(item.vendedor) === normalizeText(group.vendedor) &&
        group.categories.has(normalizeText(canonicalizeSaleCategory(item.categoria || item.produto_servico)))
      );
      const collected = Math.min(group.total, related.reduce((sum, item) => sum + getCollectedNet(item), 0));
      const receivable = related.reduce((sum, item) => {
        const parcelDates = Array.isArray(item.parcelas_datas) ? item.parcelas_datas : [];
        const parcelsInRange = parcelDates.filter((date) => date >= filter.range.start && date <= filter.range.end);
        if (parcelsInRange.length > 0 && Number(item.valor_parcela || 0) > 0) {
          return sum + parcelsInRange.length * Number(item.valor_parcela || 0);
        }
        if (item.previsao_entrada && item.previsao_entrada >= filter.range.start && item.previsao_entrada <= filter.range.end) {
          return sum + Number(item.valor_a_entrar || 0);
        }
        if (item.data >= filter.range.start && item.data <= filter.range.end && !item.previsao_entrada && parcelDates.length === 0) {
          return sum + Number(item.valor_a_entrar || 0);
        }
        return sum;
      }, 0);
      return { ...group, related, collected, receivable };
    });
  }, [registeredVendas, fechamentosMes, filter.range.start, filter.range.end]);

  const salesCategoryStats = useMemo(() => {
    const stats = new Map(OVERVIEW_SERVICE_CATEGORIES.map((category) => [category, { count: 0, valor: 0 }]));
    for (const venda of registeredVendas) {
      const category = getOverviewCategory(venda.servico || venda.produto);
      const current = stats.get(category);
      if (current) {
        current.count += 1;
        current.valor += Number(venda.valor || 0);
      }
    }
    return stats;
  }, [registeredVendas]);

  const collectedCategoryStats = useMemo(() => {
    const stats = new Map(OVERVIEW_SERVICE_CATEGORIES.map((category) => [category, 0]));
    const calculator = collectionCalculator(allCollectionSales, filter.range.start, filter.range.end);
    for (const fechamento of allCollectionClosings) {
      if (normalizeText(fechamento.status) === "cancelado") continue;
      const category = getOverviewCategory(fechamento.categoria || fechamento.produto_servico);
      stats.set(category, (stats.get(category) || 0) + calculator.getCollectedNetInPeriod(fechamento));
    }
    return stats;
  }, [allCollectionSales, allCollectionClosings, filter.range.start, filter.range.end]);
  const collectedTotal = useMemo(
    () => allCollectionClosings.reduce((total, item) => (
      normalizeText(item.status) !== "cancelado"
        ? total + collectionCalculator(allCollectionSales, filter.range.start, filter.range.end).getCollectedNetInPeriod(item)
        : total
    ), 0),
    [allCollectionSales, allCollectionClosings, filter.range.start, filter.range.end],
  );
  const receivableTotal = useMemo(
    () => fechamentosMes.reduce((total, item) => (
      normalizeText(item.status) !== "cancelado"
        ? total + getReceivableInPeriod(item, filter.range.start, filter.range.end)
        : total
    ), 0),
    [fechamentosMes, filter.range.start, filter.range.end],
  );
  const revenueChartData = useMemo(() => {
    const dailyCollected = new Map<string, number>();
    salesFinancialGroups.forEach((group) => {
      group.related.forEach((item) => {
        if (item.data < filter.range.start || item.data > filter.range.end) return;
        dailyCollected.set(item.data, (dailyCollected.get(item.data) || 0) + getCollectedNet(item));
      });
    });

    const start = new Date(`${filter.range.start}T12:00:00`);
    const rangeEnd = new Date(`${filter.range.end}T12:00:00`);
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const end = rangeEnd < today ? rangeEnd : today;
    const monthStart = new Date(filter.anchor.getFullYear(), filter.anchor.getMonth(), 1, 12);
    const monthEnd = new Date(filter.anchor.getFullYear(), filter.anchor.getMonth() + 1, 0, 12);
    let monthBusinessDays = 0;
    for (const date = new Date(monthStart); date <= monthEnd; date.setDate(date.getDate() + 1)) {
      if (date.getDay() >= 1 && date.getDay() <= 5) monthBusinessDays += 1;
    }
    const dailyTarget = monthBusinessDays > 0 ? Number(metaMensal || 0) / monthBusinessDays : 0;
    const result: Array<{ date: string; faturamento: number; meta: number }> = [];
    for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      result.push({
        date: String(date.getDate()).padStart(2, "0"),
        faturamento: allCollectionClosings.filter(item => normalizeText(item.status) !== "cancelado").reduce((sum, item) => sum + collectionCalculator(allCollectionSales, key, key).getCollectedNetInPeriod(item), 0),
        meta: date.getDay() >= 1 && date.getDay() <= 5 ? dailyTarget : 0,
      });
    }
    return result;
  }, [salesFinancialGroups, allCollectionClosings, allCollectionSales, filter.range.start, filter.range.end, filter.anchor, metaMensal]);
  const acquisitionHistory = useMemo(() => {
    const salesPerDay = registeredVendas.reduce((map, venda) => {
      map.set(venda.data, (map.get(venda.data) || 0) + 1);
      return map;
    }, new Map<string, number>());
    return (metaAdsMonth?.dailyInsights || []).slice(-10).map((day) => {
      const spend = Number(day.spend || 0);
      const conversations = getCampaignMql(day.actions);
      const contacts = getCampaignLeads(day.actions) + conversations;
      const sales = salesPerDay.get(day.date_start) || 0;
      return {
        date: new Date(`${day.date_start}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit" }),
        cpl: contacts > 0 ? spend / contacts : 0,
        cplMql: conversations > 0 ? spend / conversations : 0,
        cac: sales > 0 ? spend / sales : 0,
      };
    });
  }, [metaAdsMonth, registeredVendas]);
  const leadsHistory = useMemo(() => (metaAdsMonth?.dailyInsights || []).map((day) => {
    const conversations = getCampaignMql(day.actions);
    return {
      date: new Date(`${day.date_start}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit" }),
      leads: getCampaignLeads(day.actions) + conversations,
      mql: Number(crmMql?.daily?.[day.date_start] || 0),
    };
  }), [metaAdsMonth, crmMql]);
  const businessDays = useMemo(() => {
    const start = new Date(`${filter.range.start}T12:00:00`);
    const end = new Date(`${filter.range.end}T12:00:00`);
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    let total = 0;
    let remaining = 0;
    for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
      const weekday = date.getDay();
      if (weekday >= 1 && weekday <= 5) {
        total += 1;
        if (date > today) remaining += 1;
      }
    }
    if (today < start) remaining = total;
    if (today > end) remaining = 0;
    return { total, remaining };
  }, [filter.range.start, filter.range.end]);
  const monthBusinessDays = useMemo(() => {
    const start = new Date(filter.anchor.getFullYear(), filter.anchor.getMonth(), 1, 12);
    const end = new Date(filter.anchor.getFullYear(), filter.anchor.getMonth() + 1, 0, 12);
    let total = 0;
    for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
      if (date.getDay() >= 1 && date.getDay() <= 5) total += 1;
    }
    return total;
  }, [filter.anchor]);
  const periodMetaTarget = filter.mode === "mes" || monthBusinessDays === 0
    ? Number(metaMensal || 0)
    : (Number(metaMensal || 0) / monthBusinessDays) * businessDays.total;
  const periodSuperMetaTarget = filter.mode === "mes" || monthBusinessDays === 0
    ? Number(superMetaMensal || 0)
    : (Number(superMetaMensal || 0) / monthBusinessDays) * businessDays.total;
  const realizedMetaPct = periodMetaTarget > 0 ? Math.min((collectedTotal / periodMetaTarget) * 100, 100) : 0;
  const realizedSuperMetaPct = periodSuperMetaTarget > 0 ? Math.min((collectedTotal / periodSuperMetaTarget) * 100, 100) : 0;
  const periodLabel = filter.mode === "dia" ? "dia" : filter.mode === "semana" ? "semana" : "mês";
  const scheduledCourses = useMemo(() => registeredVendas.filter((venda) =>
    isCourseCategory(venda.produto) || isCourseCategory(venda.servico)
  ).length, [registeredVendas]);
  const cacTotal = registeredVendas.length > 0 ? selectedMonthAds / registeredVendas.length : 0;
  const cacCourses = scheduledCourses > 0 ? selectedMonthAds / scheduledCourses : 0;

  const roasLabels = useMemo<Record<string, string>>(() => ({
    geral: "Geral",
    cursos: "Todos os cursos",
    servicos: "Todos os serviços",
    ...Object.fromEntries(SERVICE_CATEGORIES.map((category) => [`categoria:${category}`, category])),
  }), []);

  const currentRoas = useMemo(() => {
    if (selectedMonthAds <= 0 || roasFilter.length === 0) return 0;
    if (roasFilter.includes("geral")) return collectedTotal / selectedMonthAds;

    const selectedCategories = new Set<string>();
    if (roasFilter.includes("cursos")) COURSE_PRODUCTS.forEach((category) => selectedCategories.add(category));
    if (roasFilter.includes("servicos")) SERVICE_OPTIONS.forEach((category) => selectedCategories.add(category));
    roasFilter.forEach((filterKey) => {
      if (filterKey.startsWith("categoria:")) selectedCategories.add(filterKey.slice("categoria:".length));
    });

    const collected = Array.from(selectedCategories).reduce(
      (total, category) => total + (collectedCategoryStats.get(category) || 0),
      0,
    );
    return collected / selectedMonthAds;
  }, [roasFilter, selectedMonthAds, collectedTotal, collectedCategoryStats]);

  const handleSync = () => {
    syncSheets.mutate(undefined, {
      onSuccess: (data) => toast({ title: `Planilha sincronizada!`, description: `${data.imported} dias importados.` }),
      onError: (err) => toast({ title: "Erro na sincronização", description: (err as Error).message, variant: "destructive" }),
    });
  };

  const dateStr = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <PageTransition>
      <DashboardLayout
        title="Visão Geral"
        subtitle={dateStr}
        actions={
          <div className="flex items-center gap-2">
            <MetricsForm currentData={today} />
            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-foreground" title="Sincronizar planilha Google" onClick={handleSync} disabled={syncSheets.isPending}>
              {syncSheets.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </Button>
            <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
              <DialogTrigger asChild>
                <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-foreground" title="Gerenciar métricas por dia">
                  <CalendarX2 className="h-4 w-4" />
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md p-0 overflow-hidden">
                <div className="bg-gradient-to-br from-destructive/10 via-accent/5 to-transparent px-6 pt-6 pb-4">
                  <DialogHeader>
                    <DialogTitle className="font-display text-lg flex items-center gap-2">
                      <CalendarX2 className="h-4 w-4 text-destructive" /> Apagar Métricas por Dia
                    </DialogTitle>
                    <p className="text-xs text-muted-foreground mt-1">Selecione o dia que deseja apagar</p>
                  </DialogHeader>
                </div>
                <div className="px-6 pb-6 max-h-[50vh] overflow-y-auto space-y-1">
                  {monthData.slice().reverse().map((m) => (
                    <div key={m.id} className="flex items-center justify-between py-3 border-b border-border/30 last:border-0">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground">
                          {new Date(m.date + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "long" })}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Fat: {formatCurrency(Number(m.faturamento_dia))} · Leads: {m.leads} · ROAS: {Number(m.roas).toFixed(1)}x
                        </p>
                      </div>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0 ml-2">
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Apagar métricas deste dia?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Dados de {new Date(m.date + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "long" })} serão removidos permanentemente.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction onClick={() => deleteMetrics.mutate(m.id, {
                              onSuccess: () => toast({ title: `Métricas apagadas!` }),
                              onError: (err) => toast({ title: "Erro", description: err.message, variant: "destructive" }),
                            })}>Apagar</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  ))}
                </div>
              </DialogContent>
            </Dialog>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="icon" className="h-9 w-9 text-destructive hover:text-destructive hover:bg-destructive/10" title="Apagar métricas de hoje">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Apagar métricas do dia?</AlertDialogTitle>
                  <AlertDialogDescription>Todos os dados de métricas de hoje serão removidos.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction disabled={!today?.id} onClick={() => today?.id && deleteMetrics.mutate(today.id, {
                    onSuccess: () => toast({ title: "Métricas do dia apagadas!" }),
                    onError: (err) => toast({ title: "Erro", description: err.message, variant: "destructive" }),
                  })}>Apagar</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        }
      >
        <DateFilterBar
          mode={filter.mode}
          onModeChange={(mode) => {
            filter.setMode(mode);
            setRoasFilter(["geral"]);
          }}
          label={filter.label}
          onBack={filter.goBack}
          onForward={filter.goForward}
        />

        <motion.div variants={container} initial="hidden" animate="show" className="space-y-5">

          <div className="flex items-center gap-3">
            <p className="text-sm font-medium text-muted-foreground">{filter.label}</p>
          </div>

          {filter.mode === "mes" && <MonthlyMetricsTimeline cardsOnly />}

          {/* ROW 1: Hero + side cards */}
          <div className="grid gap-3 sm:gap-4 grid-cols-2 md:grid-cols-12 md:auto-rows-auto">
            {/* Hero: Faturamento */}
            <motion.div
              variants={item}
              className="col-span-2 md:col-span-7 md:row-span-2 rounded-2xl relative overflow-hidden min-h-[180px] dashboard-card"
            >
              <div className="absolute -top-20 -right-20 w-60 h-60 rounded-full opacity-[0.07] blur-[80px] pointer-events-none bg-accent" />
              <div className="relative z-10 h-full flex flex-col justify-between p-4 sm:p-6">
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <TrendingUp className="h-4 w-4 text-accent/60" />
                    <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/60 font-medium">Faturamento ({periodLabel})</p>
                  </div>
                  <p className="font-display text-[2rem] sm:text-[2.8rem] md:text-[3.4rem] font-extrabold text-foreground leading-none tracking-tight">
                    <CountUp end={collectedTotal} duration={2.2} prefix="R$" separator="." decimal="," decimals={0} />
                  </p>
                  {periodMetaTarget > 0 && (
                    <p className="text-sm text-muted-foreground/50 mt-2">
                      Meta: {formatCurrency(periodMetaTarget)} · <span className={realizedMetaPct >= 80 ? "text-success" : "text-warning"}>{realizedMetaPct.toFixed(0)}%</span>
                      {periodSuperMetaTarget > 0 && (
                        <span className="ml-2 text-amber-400/70">
                          Super: {formatCurrency(periodSuperMetaTarget)} · {realizedSuperMetaPct.toFixed(0)}%
                        </span>
                      )}
                    </p>
                  )}
                </div>
                {periodMetaTarget > 0 && (
                  <div className="space-y-1.5">
                    <div className="h-1.5 w-full rounded-full overflow-hidden bg-secondary/60">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${realizedMetaPct}%` }}
                        transition={{ duration: 1.6, ease: [0.16, 1, 0.3, 1], delay: 0.4 }}
                        className="h-full rounded-full bg-accent"
                      />
                    </div>
                    {periodSuperMetaTarget > 0 && (
                      <div className="h-1.5 w-full rounded-full overflow-hidden bg-secondary/60">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${realizedSuperMetaPct}%` }}
                          transition={{ duration: 1.6, ease: [0.16, 1, 0.3, 1], delay: 0.6 }}
                          className="h-full rounded-full bg-amber-400/80"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>

            {/* Faturamento Feito */}
            <motion.div variants={item}
              role="button"
              tabIndex={0}
              onClick={openMonthlyReceivables}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") openMonthlyReceivables();
              }}
              className="col-span-1 md:col-span-5 cursor-pointer rounded-2xl p-4 sm:p-5 relative overflow-hidden min-h-[110px] dashboard-card transition-colors hover:border-amber-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
            >
              <div className="flex items-center gap-2">
                <DollarSign className="h-3.5 w-3.5 text-muted-foreground/50" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">A receber</p>
              </div>
              <p className="font-display text-xl sm:text-3xl font-bold text-foreground mt-2 tabular-nums">
                <CountUp end={receivableTotal} duration={2} prefix="R$" separator="." decimal="," decimals={0} />
              </p>
            </motion.div>

            {/* ROAS with filter */}
            <motion.div variants={item}
              className="col-span-2 md:col-span-5 rounded-2xl p-4 sm:p-5 relative overflow-hidden min-h-[180px] dashboard-card"
            >
              <div className="flex items-start justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5 text-muted-foreground/50" />
                  <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">ROAS</p>
                </div>
                <span className={`text-[10px] font-semibold px-2 py-1 rounded-md ${
                  currentRoas >= 3 ? "bg-success/10 text-success" : currentRoas >= 1 ? "bg-accent/10 text-accent" : "bg-destructive/10 text-destructive"
                }`}>
                  {currentRoas >= 3 ? "Excelente" : currentRoas >= 1 ? "Positivo" : "Baixo"}
                </span>
              </div>
              <div
                data-lenis-prevent
                className="flex max-h-24 touch-pan-y flex-wrap gap-1.5 mb-3 overflow-y-auto overscroll-contain pr-2"
                onWheel={(event) => event.stopPropagation()}
                onTouchMove={(event) => event.stopPropagation()}
              >
                {Object.entries(roasLabels).map(([key, label]) => {
                  const isActive = roasFilter.includes(key);
                  return (
                    <button
                      key={key}
                      onClick={() => {
                        if (key === "geral") {
                          setRoasFilter(["geral"]);
                        } else {
                          const next = isActive
                            ? roasFilter.filter(f => f !== key)
                            : [...roasFilter.filter(f => f !== "geral"), key];
                          setRoasFilter(next.length === 0 ? ["geral"] : next);
                        }
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors ${
                        isActive
                          ? "bg-accent/20 text-accent border border-accent/30"
                          : "bg-secondary/30 text-muted-foreground/60 border border-border/20 hover:bg-secondary/50"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="font-display text-xl sm:text-3xl font-bold text-foreground tabular-nums">
                <CountUp end={currentRoas} duration={2} suffix="x" decimals={2} />
              </p>
            </motion.div>
          </div>

          {/* ROW 1.5: Faturamento Feito, Marcado, Vendas */}
          <div className="grid gap-3 sm:gap-4 grid-cols-2 md:grid-cols-4">
            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <TrendingUp className="h-3.5 w-3.5 text-accent/60" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">Fat. Feito</p>
              </div>
              <p className="font-display text-xl sm:text-2xl font-bold text-foreground leading-none tabular-nums">
                <CountUp end={collectedTotal} duration={2} prefix="R$" separator="." decimal="," decimals={0} />
              </p>
            </motion.div>

            <motion.div
              variants={item}
              role="button"
              tabIndex={0}
              onClick={openMonthlyReceivables}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") openMonthlyReceivables();
              }}
              className="cursor-pointer rounded-2xl p-4 sm:p-5 dashboard-card transition-colors hover:border-amber-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
            >
              <div className="flex items-center gap-2 mb-3">
                <TrendingUp className="h-3.5 w-3.5 text-muted-foreground/50" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">A receber</p>
              </div>
              <p className="font-display text-xl sm:text-2xl font-bold text-foreground leading-none tabular-nums">
                <CountUp end={receivableTotal} duration={2} prefix="R$" separator="." decimal="," decimals={0} />
              </p>
            </motion.div>

            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <CalendarDays className="h-3.5 w-3.5 text-muted-foreground/50" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">Vendas ({registeredVendas.length})</p>
              </div>
              <p className="font-display text-xl sm:text-2xl font-bold text-foreground leading-none tabular-nums">
                <CountUp end={registeredVendasTotal} duration={2} prefix="R$" separator="." decimal="," decimals={0} />
              </p>
              <p className="text-xs text-muted-foreground/40 mt-1">{registeredVendas.length} registradas · Com. {formatCurrency(registeredVendasComissao)}</p>
            </motion.div>

            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <DollarSign className="h-3.5 w-3.5 text-accent/60" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">Investido (ADS)</p>
              </div>
              <p className="font-display text-xl sm:text-2xl font-bold text-foreground leading-none tabular-nums">
                <CountUp end={selectedMonthAds} duration={2} prefix="R$" separator="." decimal="," decimals={0} />
              </p>
            </motion.div>
          </div>

          {/* ROW 1.6: Todas as categorias de vendas */}
          <div className="grid gap-3 sm:gap-4 grid-cols-2 md:grid-cols-3">
            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card dashboard-card-accent">
              <div className="flex items-center gap-2 mb-3">
                <Briefcase className="h-3.5 w-3.5 text-accent/60" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">Total vendido</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground/50 mb-1">Vendido</p>
                  <p className="font-display text-lg sm:text-xl font-bold text-accent leading-none tabular-nums"><CountUp end={registeredVendasTotal} duration={2} prefix="R$" separator="." decimal="," decimals={0} /></p>
                </div>
                <div>
                  <p className="text-[9px] uppercase tracking-wider text-muted-foreground/50 mb-1">Coletado</p>
                  <p className="font-display text-lg sm:text-xl font-bold text-success leading-none tabular-nums"><CountUp end={collectedTotal} duration={2} prefix="R$" separator="." decimal="," decimals={0} /></p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground/40 mt-1">{registeredVendas.length} vendas</p>
            </motion.div>
            {OVERVIEW_SERVICE_CATEGORIES.map((category) => {
              const st = salesCategoryStats.get(category) || { count: 0, valor: 0 };
              const collected = collectedCategoryStats.get(category) || 0;
              return (
                <motion.div key={category} variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
                  <div className="flex items-center gap-2 mb-3">
                    <Briefcase className="h-3.5 w-3.5 text-muted-foreground/50" />
                    <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">{category}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-[9px] uppercase tracking-wider text-muted-foreground/50 mb-1">Vendido</p>
                      <p className="font-display text-lg sm:text-xl font-bold text-foreground leading-none tabular-nums"><CountUp end={st.valor} duration={2} prefix="R$" separator="." decimal="," decimals={0} /></p>
                    </div>
                    <div>
                      <p className="text-[9px] uppercase tracking-wider text-muted-foreground/50 mb-1">Coletado</p>
                      <p className="font-display text-lg sm:text-xl font-bold text-success leading-none tabular-nums"><CountUp end={collected} duration={2} prefix="R$" separator="." decimal="," decimals={0} /></p>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground/40 mt-1">{st.count} vendas</p>
                </motion.div>
              );
            })}
          </div>


          <div className="grid gap-3 sm:gap-4 grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 relative dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <Target className="h-3.5 w-3.5 text-accent/60" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">Dias úteis restantes</p>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold text-foreground leading-none tabular-nums">
                <CountUp end={businessDays.remaining} duration={2} />
              </p>
              <p className="text-xs text-muted-foreground/40 mt-1.5">de {businessDays.total} dias úteis no período</p>
            </motion.div>

            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <Users className="h-3.5 w-3.5 text-muted-foreground/50" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">Leads CRM</p>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold text-foreground leading-none tabular-nums">
                {crmReportLeads == null ? "—" : <CountUp end={crmReportLeads} duration={2} />}
              </p>
              <p className="text-xs text-muted-foreground/40 mt-1.5">{crmReportLeads == null ? "Relatório CRM indisponível" : "Relatório completo do CRM"}</p>
              <p className="text-[10px] text-muted-foreground/35 mt-0.5">Meta: {campaignMetaLeads} leads + {metaConversations} conversas</p>
            </motion.div>

            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <UserCheck className="h-3.5 w-3.5 text-accent/60" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">MQL</p>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold text-accent leading-none tabular-nums">
                <CountUp end={qualifiedMql} duration={2} />
              </p>
              {(crmReportLeads ?? campaignLeads) > 0 && <p className="text-xs text-muted-foreground/40 mt-1.5">CRM · 3, 4 ou 5 estrelas · {((qualifiedMql / (crmReportLeads ?? campaignLeads)) * 100).toFixed(1)}%</p>}
            </motion.div>

            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <DollarSign className="h-3.5 w-3.5 text-muted-foreground/50" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">CAC Total</p>
              </div>
              <p className="font-display text-2xl font-bold text-foreground leading-none tabular-nums">{formatCurrency(cacTotal)}</p>
            </motion.div>

            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <DollarSign className="h-3.5 w-3.5 text-primary/70" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">CAC Cursos</p>
              </div>
              <p className="font-display text-2xl font-bold text-primary leading-none tabular-nums">{formatCurrency(cacCourses)}</p>
            </motion.div>

            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <ClipboardCheck className="h-3.5 w-3.5 text-accent/60" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">Cursos Marcados</p>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold text-foreground leading-none tabular-nums">
                <CountUp end={scheduledCourses} duration={2} />
              </p>
            </motion.div>

            <motion.div variants={item} className="rounded-2xl p-4 sm:p-5 dashboard-card">
              <div className="flex items-center gap-2 mb-3">
                <GraduationCap className="h-3.5 w-3.5 text-success/60" />
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-medium">Cursos Feitos</p>
              </div>
              <p className="font-display text-2xl sm:text-3xl font-bold text-success leading-none tabular-nums">
                <CountUp end={completedCourses} duration={2} />
              </p>
            </motion.div>
          </div>

          <section className="rounded-2xl p-4 sm:p-5 dashboard-card">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">Taxas das reuniões</h2>
                <p className="mt-1 text-xs text-muted-foreground">{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(`${meetingMonth}-15T12:00:00`))} · Agenda Closer</p>
              </div>
              {(meetingsLoading || meetingMetricsLoading) && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {[
                ["Agendamento", meetingRates.schedulingRate, "Marcadas ÷ leads trabalhados"],
                ["Comparecimento", meetingRates.attendanceRate, "Realizadas ÷ marcadas"],
                ["Não comparecimento", meetingRates.noShowRate, "Faltas ÷ marcadas"],
                ["Cancelamento", meetingRates.cancellationRate, "Canceladas ÷ marcadas"],
                ["Reagendamento", meetingRates.reschedulingRate, "Reagendadas ÷ marcadas"],
              ].map(([label, value, formula]) => (
                <div key={label} className="rounded-xl border border-border/70 bg-background/40 p-3">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="mt-2 text-xl font-bold tabular-nums text-foreground">
                    {value == null ? "—" : `${Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}
                  </p>
                  <p className="mt-1 text-[10px] leading-tight text-muted-foreground">{formula}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[10px] text-muted-foreground">As taxas de falta e reagendamento aparecem quando esses dados forem informados em Métricas de Reuniões. “—” indica que falta base para calcular.</p>
          </section>

          {/* ROW 3: Charts */}
          <div className="grid gap-3 sm:gap-5 grid-cols-1 lg:grid-cols-2">
            <motion.div variants={item}><RevenueChart data={revenueChartData} /></motion.div>
            <motion.div variants={item}>
              <LeadsPieChart leads={campaignLeads} leadsMql={qualifiedMql} series={leadsHistory} />
            </motion.div>
          </div>

          <div className="grid gap-3 sm:gap-5 grid-cols-1 lg:grid-cols-2">
            <motion.div variants={item}>
              <CostBarChart custoLead={currentCpl} custoMql={currentCplMql} cac={cacTotal} history={acquisitionHistory} />
            </motion.div>
            <motion.div variants={item}>
              <LeadsFunnelChart data={leadsHistory} />
            </motion.div>
          </div>

          <motion.div variants={item}>
            <SurveyInsightsPanel />
          </motion.div>

        </motion.div>
      </DashboardLayout>
    </PageTransition>
  );
};

export default Dashboard;






