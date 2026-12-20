import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { GraphError, type GraphClient } from '../../graph/client';
import { loadSignInLogs, signInLogSubject } from '../../graph/signInLogs';
import type {
  ConditionalAccessFilter,
  SignInEvent,
  SignInQueryResult,
  SignInResultFilter,
} from '../../models/signInLog';
import type { TenantNode } from '../../models/tenantGraph';
import { metadataText, nodeApiId } from '../../utils/graphUtils';

const defaultRangeDays = 7;
const pageSize = 25;
const defaultAutoLoadDelayMs = 180;

type SignInSubjectNode = NonNullable<ReturnType<typeof signInLogSubject>>;

type SignInSummary = {
  caFailures: number;
  failures: number;
  reportOnly: number;
  total: number;
};

export type SignInInvestigationState = {
  caFilter: ConditionalAccessFilter;
  error?: string;
  events: SignInEvent[];
  hasLoaded: boolean;
  includePolicyDetails: boolean;
  loading: boolean;
  nextLink?: string;
  rangeDays: number;
  resultFilter: SignInResultFilter;
  selectedEventId?: string;
  subjectKey?: string;
};

export type SignInInvestigationAction =
  | { type: 'loadFailed'; error: string }
  | { type: 'loadStarted' }
  | { type: 'loadSucceeded'; mode: 'append' | 'replace'; result: SignInQueryResult }
  | { type: 'reset'; subjectKey?: string }
  | { type: 'restore'; state: SignInInvestigationState }
  | { type: 'selectEvent'; eventId: string }
  | { type: 'setCaFilter'; caFilter: ConditionalAccessFilter }
  | { type: 'setIncludePolicyDetails'; includePolicyDetails: boolean }
  | { type: 'setRangeDays'; rangeDays: number }
  | { type: 'setResultFilter'; resultFilter: SignInResultFilter };

type FilterOverrides = Partial<
  Pick<SignInInvestigationState, 'caFilter' | 'includePolicyDetails' | 'rangeDays' | 'resultFilter'>
>;

type PinnedProjection = {
  eventId: string;
  subject: SignInSubjectNode;
  subjectKey: string;
};

export function signInSubjectKey(node: TenantNode | undefined): string | undefined {
  const subject = signInLogSubject(node);
  if (!subject) {
    return undefined;
  }

  if (subject.type === 'user') {
    const id = nodeApiId(subject).trim().toLowerCase();
    const upn = (metadataText(subject, 'upn') ?? subject.subtitle ?? '').trim().toLowerCase();
    return `user:${id || upn || subject.id.toLowerCase()}`;
  }

  if (subject.type === 'signInEvent') {
    const userId = metadataText(subject, 'userId')?.trim().toLowerCase();
    const upn = metadataText(subject, 'userPrincipalName')?.trim().toLowerCase();
    if (userId || upn) {
      return `user:${userId || upn}`;
    }
    return `signInEvent:${subject.id.toLowerCase()}`;
  }

  return `${subject.type}:${subject.id.toLowerCase()}`;
}

export function createSignInInvestigationController(
  client: GraphClient,
  options?: { autoLoadDelayMs?: number },
) {
  const autoLoadDelayMs = options?.autoLoadDelayMs ?? defaultAutoLoadDelayMs;
  const cache = new Map<string, SignInInvestigationState>();
  const listeners = new Set<() => void>();

  let activeSubject: SignInSubjectNode | undefined;
  let activeSubjectKey: string | undefined;
  let pinnedProjection: PinnedProjection | null = null;
  let state: SignInInvestigationState = initialSignInInvestigationState();
  let requestId = 0;
  let abortController: AbortController | null = null;
  let autoLoadTimer: ReturnType<typeof setTimeout> | null = null;

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const cancelAutoLoad = () => {
    if (autoLoadTimer !== null) {
      clearTimeout(autoLoadTimer);
      autoLoadTimer = null;
    }
  };

  const cancelInFlight = () => {
    cancelAutoLoad();
    requestId += 1;
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
  };

  const persistActiveState = () => {
    if (activeSubjectKey && state.subjectKey === activeSubjectKey) {
      cache.set(activeSubjectKey, { ...state, loading: false });
    }
  };

  const resolveEffectiveTarget = (
    node: TenantNode | undefined,
  ): { isPinnedEvent: boolean; subject: SignInSubjectNode | undefined; subjectKey: string | undefined } => {
    if (node?.type === 'signInEvent' && pinnedProjection && nodeApiId(node) === pinnedProjection.eventId) {
      return {
        isPinnedEvent: true,
        subject: pinnedProjection.subject,
        subjectKey: pinnedProjection.subjectKey,
      };
    }

    return {
      isPinnedEvent: false,
      subject: signInLogSubject(node),
      subjectKey: signInSubjectKey(node),
    };
  };

  const load = async (mode: 'append' | 'replace', overrides?: FilterOverrides): Promise<void> => {
    if (!activeSubject || !activeSubjectKey) {
      return;
    }

    cancelInFlight();
    const currentRequestId = requestId;
    const targetSubjectKey = activeSubjectKey;
    const targetSubject = activeSubject;
    const controller = new AbortController();
    abortController = controller;

    const nextQueryState: SignInInvestigationState = {
      ...state,
      ...overrides,
      error: undefined,
      loading: true,
      subjectKey: targetSubjectKey,
    };
    state = nextQueryState;
    emit();

    try {
      const result = await loadSignInLogs(
        client,
        {
          caFilter: nextQueryState.caFilter,
          includePolicyDetails: nextQueryState.includePolicyDetails,
          node: targetSubject,
          rangeDays: nextQueryState.rangeDays,
          resultFilter: nextQueryState.resultFilter,
          top: pageSize,
        },
        mode === 'append' ? nextQueryState.nextLink : undefined,
        controller.signal,
      );

      if (
        currentRequestId !== requestId ||
        controller.signal.aborted ||
        activeSubjectKey !== targetSubjectKey
      ) {
        return;
      }

      abortController = null;
      state = {
        ...signInInvestigationReducer(state, { type: 'loadSucceeded', mode, result }),
        subjectKey: targetSubjectKey,
      };
      cache.set(targetSubjectKey, { ...state, loading: false });
      emit();
    } catch (loadError) {
      if (
        currentRequestId !== requestId ||
        controller.signal.aborted ||
        activeSubjectKey !== targetSubjectKey
      ) {
        return;
      }

      abortController = null;
      state = {
        ...signInInvestigationReducer(state, {
          type: 'loadFailed',
          error: signInErrorMessage(loadError),
        }),
        subjectKey: targetSubjectKey,
      };
      cache.set(targetSubjectKey, { ...state, loading: false });
      emit();
    }
  };

  const scheduleAutoLoad = (autoLoad: boolean) => {
    cancelAutoLoad();
    if (!autoLoad || !activeSubject || !activeSubjectKey || state.hasLoaded || state.loading || state.error) {
      return;
    }
    const scheduledKey = activeSubjectKey;
    autoLoadTimer = setTimeout(() => {
      autoLoadTimer = null;
      if (activeSubjectKey === scheduledKey && !state.hasLoaded && !state.loading && !state.error) {
        void load('replace');
      }
    }, autoLoadDelayMs);
  };

  const updateFilter = <K extends keyof FilterOverrides>(key: K, value: NonNullable<FilterOverrides[K]>) => {
    const shouldReload = Boolean(activeSubject && (state.hasLoaded || state.loading));
    const nextState: SignInInvestigationState = {
      ...state,
      [key]: value,
    };
    state = nextState;
    persistActiveState();
    emit();

    if (shouldReload) {
      void load('replace', { [key]: value });
    }
  };

  return {
    dispose() {
      cancelInFlight();
      listeners.clear();
    },
    getActiveSubject(): SignInSubjectNode | undefined {
      return activeSubject;
    },
    getPreviewSnapshot(node: TenantNode | undefined): {
      state: SignInInvestigationState;
      subject: SignInSubjectNode | undefined;
    } {
      const target = resolveEffectiveTarget(node);
      if (target.subjectKey === state.subjectKey) {
        return { state, subject: target.subject };
      }
      const cached = target.subjectKey ? cache.get(target.subjectKey) : undefined;
      return {
        state: cached
          ? { ...cached, loading: false, subjectKey: target.subjectKey }
          : { ...initialSignInInvestigationState(), subjectKey: target.subjectKey },
        subject: target.subject,
      };
    },
    getSnapshot(): SignInInvestigationState {
      return state;
    },
    load,
    pinProjection(eventId: string) {
      if (!activeSubject || !activeSubjectKey) {
        return;
      }
      pinnedProjection = {
        eventId,
        subject: activeSubject,
        subjectKey: activeSubjectKey,
      };
    },
    resetAndLoad() {
      void load('replace');
    },
    selectEvent(eventId: string) {
      state = signInInvestigationReducer(state, { type: 'selectEvent', eventId });
      persistActiveState();
      emit();
    },
    setCaFilter(caFilter: ConditionalAccessFilter) {
      updateFilter('caFilter', caFilter);
    },
    setIncludePolicyDetails(includePolicyDetails: boolean) {
      updateFilter('includePolicyDetails', includePolicyDetails);
    },
    setNode(node: TenantNode | undefined, autoLoad: boolean) {
      const target = resolveEffectiveTarget(node);
      if (!target.isPinnedEvent) {
        pinnedProjection = null;
      }

      if (target.subjectKey === activeSubjectKey) {
        activeSubject = target.subject;
        if (node?.type === 'signInEvent') {
          const projectedEventId = nodeApiId(node);
          if (state.events.some((event) => event.id === projectedEventId) && state.selectedEventId !== projectedEventId) {
            state = signInInvestigationReducer(state, { type: 'selectEvent', eventId: projectedEventId });
            persistActiveState();
            emit();
          }
        }
        scheduleAutoLoad(autoLoad);
        return;
      }

      // Persist ONLY the outgoing subject's state under the outgoing key before switching
      persistActiveState();
      cancelInFlight();

      activeSubject = target.subject;
      activeSubjectKey = target.subjectKey;

      const cached = activeSubjectKey ? cache.get(activeSubjectKey) : undefined;
      state = cached
        ? { ...cached, loading: false, subjectKey: activeSubjectKey }
        : { ...initialSignInInvestigationState(), subjectKey: activeSubjectKey };
      emit();

      scheduleAutoLoad(autoLoad);
    },
    setRangeDays(rangeDays: number) {
      updateFilter('rangeDays', rangeDays);
    },
    setResultFilter(resultFilter: SignInResultFilter) {
      updateFilter('resultFilter', resultFilter);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type SignInInvestigationHandle = ReturnType<typeof useSignInInvestigation>;

export function useSignInInvestigation(
  client: GraphClient,
  node: TenantNode | undefined,
  options?: { autoLoad?: boolean },
) {
  const autoLoad = options?.autoLoad ?? true;
  const controller = useMemo(() => createSignInInvestigationController(client), [client]);

  useEffect(() => () => controller.dispose(), [controller]);

  useEffect(() => {
    controller.setNode(node, autoLoad);
  }, [autoLoad, controller, node]);

  const rawState = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const preview = controller.getPreviewSnapshot(node);
  const state = rawState.subjectKey === preview.state.subjectKey ? rawState : preview.state;
  const subject = preview.subject;
  const supported = Boolean(subject);
  const selectedEvent = state.events.find((event) => event.id === state.selectedEventId) ?? state.events[0];
  const summary = useMemo(() => summarizeSignIns(state.events), [state.events]);

  const actions = useMemo(
    () => ({
      load: (mode: 'append' | 'replace') => controller.load(mode),
      pinProjection: (eventId: string) => controller.pinProjection(eventId),
      resetAndLoad: () => controller.resetAndLoad(),
      selectEvent: (eventId: string) => controller.selectEvent(eventId),
      setCaFilter: (caFilter: ConditionalAccessFilter) => controller.setCaFilter(caFilter),
      setIncludePolicyDetails: (includePolicyDetails: boolean) =>
        controller.setIncludePolicyDetails(includePolicyDetails),
      setRangeDays: (rangeDays: number) => controller.setRangeDays(rangeDays),
      setResultFilter: (resultFilter: SignInResultFilter) => controller.setResultFilter(resultFilter),
    }),
    [controller],
  );

  return {
    actions,
    autoLoadPending: Boolean(autoLoad && supported && !state.hasLoaded && !state.error),
    selectedEvent,
    state,
    subject,
    summary,
    supported,
  };
}

export function initialSignInInvestigationState(): SignInInvestigationState {
  return {
    caFilter: 'all',
    events: [],
    hasLoaded: false,
    includePolicyDetails: false,
    loading: false,
    rangeDays: defaultRangeDays,
    resultFilter: 'all',
  };
}

export function signInInvestigationReducer(
  state: SignInInvestigationState,
  action: SignInInvestigationAction,
): SignInInvestigationState {
  switch (action.type) {
    case 'loadFailed':
      return { ...state, error: action.error, loading: false };
    case 'loadStarted':
      return { ...state, error: undefined, loading: true };
    case 'loadSucceeded':
      return {
        ...state,
        events: action.mode === 'append' ? [...state.events, ...action.result.events] : action.result.events,
        hasLoaded: true,
        loading: false,
        nextLink: action.result.nextLink,
        selectedEventId:
          action.mode === 'append'
            ? state.selectedEventId ?? action.result.events[0]?.id
            : action.result.events.some((event) => event.id === state.selectedEventId)
              ? state.selectedEventId
              : action.result.events[0]?.id,
      };
    case 'reset':
      return {
        ...state,
        error: undefined,
        events: [],
        hasLoaded: false,
        loading: false,
        nextLink: undefined,
        selectedEventId: undefined,
        subjectKey: action.subjectKey ?? state.subjectKey,
      };
    case 'restore':
      return { ...action.state, loading: false };
    case 'selectEvent':
      return { ...state, selectedEventId: action.eventId };
    case 'setCaFilter':
      return { ...state, caFilter: action.caFilter };
    case 'setIncludePolicyDetails':
      return { ...state, includePolicyDetails: action.includePolicyDetails };
    case 'setRangeDays':
      return { ...state, rangeDays: action.rangeDays };
    case 'setResultFilter':
      return { ...state, resultFilter: action.resultFilter };
    default:
      return state;
  }
}

function summarizeSignIns(events: SignInEvent[]): SignInSummary {
  return {
    total: events.length,
    failures: events.filter((event) => event.status.errorCode !== 0).length,
    caFailures: events.filter((event) => event.ca.state === 'failed').length,
    reportOnly: events.filter((event) => event.ca.state === 'reportOnly').length,
  };
}

export function signInErrorMessage(error: unknown): string {
  if (error instanceof GraphError && (error.status === 401 || error.status === 403)) {
    return 'Missing sign-in log access. Grant AuditLog.Read.All and use an account with Reports Reader or Security Reader. CA details also require Policy.Read.ConditionalAccess.';
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'Unable to load sign-in logs.';
}
