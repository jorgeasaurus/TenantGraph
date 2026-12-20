import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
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
};

export type SignInInvestigationAction =
  | { type: 'loadFailed'; error: string }
  | { type: 'loadStarted' }
  | { type: 'loadSucceeded'; mode: 'append' | 'replace'; result: SignInQueryResult }
  | { type: 'reset' }
  | { type: 'restore'; state: SignInInvestigationState }
  | { type: 'selectEvent'; eventId: string }
  | { type: 'setCaFilter'; caFilter: ConditionalAccessFilter }
  | { type: 'setIncludePolicyDetails'; includePolicyDetails: boolean }
  | { type: 'setRangeDays'; rangeDays: number }
  | { type: 'setResultFilter'; resultFilter: SignInResultFilter };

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

export function useSignInInvestigation(
  client: GraphClient,
  node: TenantNode | undefined,
  options?: { autoLoad?: boolean },
) {
  const autoLoad = options?.autoLoad ?? true;
  const [state, dispatch] = useReducer(signInInvestigationReducer, undefined, initialSignInInvestigationState);
  const subject = signInLogSubject(node);
  const subjectKey = signInSubjectKey(node);
  const supported = Boolean(subject);
  const cacheRef = useRef<Map<string, SignInInvestigationState>>(new Map());
  const activeSubjectKeyRef = useRef<string | undefined>(subjectKey);
  const latestStateRef = useRef(state);
  const filterReloadArmedRef = useRef(false);
  const selectedEvent = state.events.find((event) => event.id === state.selectedEventId) ?? state.events[0];
  const summary = useMemo(() => summarizeSignIns(state.events), [state.events]);

  useEffect(() => {
    latestStateRef.current = state;
    if (subjectKey) {
      cacheRef.current.set(subjectKey, state);
    }
  }, [state, subjectKey]);

  useEffect(() => {
    if (activeSubjectKeyRef.current === subjectKey) {
      // Same underlying subject (e.g., user -> projected signInEvent for that user): preserve events!
      if (node?.type === 'signInEvent') {
        const projectedEventId = nodeApiId(node);
        if (latestStateRef.current.events.some((event) => event.id === projectedEventId)) {
          dispatch({ type: 'selectEvent', eventId: projectedEventId });
        }
      }
      return;
    }

    if (activeSubjectKeyRef.current) {
      cacheRef.current.set(activeSubjectKeyRef.current, latestStateRef.current);
    }
    activeSubjectKeyRef.current = subjectKey;
    filterReloadArmedRef.current = false;

    const cached = subjectKey ? cacheRef.current.get(subjectKey) : undefined;
    if (cached) {
      dispatch({ type: 'restore', state: cached });
    } else {
      dispatch({ type: 'reset' });
    }
  }, [node, subjectKey]);

  const load = useCallback(
    async (mode: 'append' | 'replace') => {
      if (!subject) {
        return;
      }

      dispatch({ type: 'loadStarted' });

      try {
        const result = await loadSignInLogs(
          client,
          {
            caFilter: state.caFilter,
            includePolicyDetails: state.includePolicyDetails,
            node: subject,
            rangeDays: state.rangeDays,
            resultFilter: state.resultFilter,
            top: pageSize,
          },
          mode === 'append' ? state.nextLink : undefined,
        );
        dispatch({ type: 'loadSucceeded', mode, result });
      } catch (loadError) {
        dispatch({ type: 'loadFailed', error: signInErrorMessage(loadError) });
      }
    },
    [
      client,
      subject,
      state.caFilter,
      state.includePolicyDetails,
      state.nextLink,
      state.rangeDays,
      state.resultFilter,
    ],
  );

  // Auto-load once per subject when mounted in active Sign-ins view
  useEffect(() => {
    if (!autoLoad || !subject || state.hasLoaded || state.loading || state.error) {
      return;
    }
    void load('replace');
  }, [autoLoad, load, state.error, state.hasLoaded, state.loading, subject]);

  // Auto-reload when filters change after initial load
  useEffect(() => {
    if (!filterReloadArmedRef.current) {
      if (state.hasLoaded) {
        filterReloadArmedRef.current = true;
      }
      return;
    }
    if (subject && state.hasLoaded && !state.loading) {
      void load('replace');
    }
    // Intentionally triggers only on filter value changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.caFilter, state.includePolicyDetails, state.rangeDays, state.resultFilter]);

  const resetAndLoad = useCallback(() => {
    void load('replace');
  }, [load]);

  return {
    actions: {
      load,
      resetAndLoad,
      selectEvent: (eventId: string) => dispatch({ type: 'selectEvent', eventId }),
      setCaFilter: (caFilter: ConditionalAccessFilter) => dispatch({ type: 'setCaFilter', caFilter }),
      setIncludePolicyDetails: (includePolicyDetails: boolean) =>
        dispatch({ type: 'setIncludePolicyDetails', includePolicyDetails }),
      setRangeDays: (rangeDays: number) => dispatch({ type: 'setRangeDays', rangeDays }),
      setResultFilter: (resultFilter: SignInResultFilter) => dispatch({ type: 'setResultFilter', resultFilter }),
    },
    selectedEvent,
    state,
    summary,
    supported,
  };
}

export function initialSignInInvestigationState(): SignInInvestigationState {
  return {
    caFilter: 'all',
    events: [],
    hasLoaded: false,
    includePolicyDetails: true,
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
        nextLink: undefined,
        selectedEventId: undefined,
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
