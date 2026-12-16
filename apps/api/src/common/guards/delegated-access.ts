import { moduleForPath, type DelegatedAction } from '@brokeriq/shared';

/** Firm membership and authorization management always belong to the Broker Admin. */
export function delegatedEndpoint(
  path: string,
  method: string,
  body?: { action?: string; status?: string },
): { module: string; actions: DelegatedAction[] } | null {
  if (/^\/(admin|webhooks|invites|broker-invites)(\/|$)/.test(path)) return null;
  if (/^\/broker\/(onboarding|webhook-key)(\/|$)/.test(path)) return null;
  if (/^\/broker\/team\/(invite|invites)(\/|$)/.test(path)) return null;
  if (/^\/broker\/invites(?:\/|$)/.test(path)) {
    const action =
      method === 'GET' || method === 'HEAD'
        ? 'view'
        : method === 'DELETE'
          ? 'delete'
          : /\/(send|delivery-review)$/.test(path)
            ? 'send'
            : method === 'POST'
              ? 'create'
              : 'edit';
    return { module: 'broker_referrals', actions: ['view', action] };
  }
  if (/^\/cobroking\/visits(?:\/|$)/.test(path))
    return {
      module: 'cobroking',
      actions: [
        'view',
        ['GET', 'HEAD'].includes(method)
          ? 'view'
          : /\/(approve-terms|review|owner-confirmation|resolve-dispute|payout)$/.test(path)
            ? 'approve'
            : path === '/cobroking/visits'
              ? 'create'
              : 'edit',
      ],
    };
  if (/^\/cobroking\/shortlists(?:\/|$)/.test(path))
    return { module: 'cobroking', actions: ['view', ['GET', 'HEAD'].includes(method) ? 'view' : path.endsWith('/revoke') ? 'edit' : 'create'] };
  if (path === '/broker/referrals') return { module: 'broker_referrals', actions: ['view'] };
  if (/^\/broker\/tokens(?:\/|$)/.test(path)) return { module: 'visit_tokens', actions: method === 'PATCH' ? ['view', 'verify_token_payment'] : ['view'] };
  if (
    /^\/broker\/team\/(members\/)?[^/]+$/.test(path) &&
    !['GET', 'HEAD'].includes(method) &&
    path !== '/broker/team/targets' &&
    path !== '/broker/team/agent-location' &&
    path !== '/broker/team/agent-kyc'
  )
    return null;

  const module = /^\/broker\/team\/agents\/:[^/]+\/kyc$/.test(path)
    ? 'kyc'
    : path === '/broker/team/agent-location'
      ? 'time_logging'
      : /^\/broker\/(profile|business-hours)(\/|$)/.test(path)
        ? 'team'
        : moduleForPath(path, 'api');
  // These surfaces can act across several business modules or return firm-wide
  // aggregates and credentials. They require their own scoped implementation.
  if (path === '/chat/threads/:id') {
    const action = method === 'GET' || method === 'HEAD' ? 'view' : method === 'POST' ? 'send' : method === 'DELETE' ? 'delete' : null;
    return action ? { module: 'inbox', actions: [action] } : null;
  }
  if (path === '/chat/threads/:id/report' && method === 'POST') return { module: 'inbox', actions: ['edit'] };
  if (path === '/media/kyc/:id' && ['GET', 'HEAD'].includes(method)) return { module: 'kyc', actions: ['view'] };
  // Organising one's own chats never grants send/edit/delete rights over the conversations.
  if (/^\/(messaging|chat)\/folders(?:\/|$)/.test(path)) return { module: 'inbox', actions: ['view'] };
  if (path.startsWith('/broker/team/agent-kyc/workflow/')) return { module: 'kyc', actions: ['GET', 'HEAD'].includes(method) ? ['view'] : ['view', 'approve'] };
  if (method === 'GET' && ['/broker/dashboard/agent-assignments', '/broker/dashboard/agent-assignments/:agentid'].includes(path))
    return { module: 'team', actions: ['view'] };
  if (method === 'GET' && ['/broker/today', '/broker/dashboard/metrics', '/broker/dashboard/records'].includes(path))
    return { module: 'today', actions: ['view'] };
  if (path === '/broker/performance' && method === 'GET') return { module: 'team', actions: ['view'] };
  if (['/broker/analytics', '/broker/analytics/records', '/broker/reports', '/broker/weekly-report'].includes(path) && ['GET', 'HEAD'].includes(method))
    return { module: 'reports', actions: ['view'] };
  if (/^\/broker\/reports\/(export\.(csv|pdf)|download-link)$/.test(path)) return { module: 'reports', actions: ['view', 'export'] };
  if (path === '/inventory/:id/half-media' || path === '/inventory/:id/half-media/preview/:token')
    return { module: 'inventory', actions: ['view', 'approve_details'] };
  if (path === '/inventory/:id/access' && method === 'GET') return { module: 'inventory', actions: ['view'] };
  if (path === '/inventory/access/sector-delegations' && method === 'GET') return { module: 'inventory', actions: ['view'] };
  if (path === '/inventory/access/sector-delegations/:id/review' && method === 'POST') return { module: 'inventory', actions: ['view', 'approve_details'] };
  if ((path === '/inventory/access/sector-preview' && method === 'GET') || (path === '/inventory/access/sector-grant' && method === 'POST'))
    return { module: 'inventory', actions: ['view', 'approve_details'] };
  if (path === '/inventory/:id/access/request' && method === 'POST') return { module: 'inventory', actions: ['view'] };
  if ((path === '/inventory/:id/access/agents' && method === 'GET') || (path === '/inventory/:id/access/grant' && method === 'POST'))
    return { module: 'inventory', actions: ['view', 'approve_details'] };
  if (path === '/inventory/:id/access/:agentid/review' && method === 'POST') return { module: 'inventory', actions: ['view', 'approve_details'] };
  if (/^\/inventory\/client-links(?:\/|$)/.test(path)) return { module: 'inventory', actions: ['view'] };
  if (path === '/inventory/:id/photo-gallery' && method === 'POST') return { module: 'inventory', actions: ['view'] };
  if (path === '/inventory/:id/agent-cover-photo' && method === 'PATCH') return { module: 'inventory', actions: ['view', 'edit'] };
  if (path === '/inventory/:id' && method === 'DELETE') return { module: 'inventory', actions: ['view', 'delete'] };
  if (path === '/inventory/:id/units' && method === 'POST') return { module: 'inventory', actions: ['view', 'edit', 'create'] };
  if (path === '/inventory/:id' && method === 'PATCH') return { module: 'inventory', actions: ['view', 'edit'] };
  if (path === '/inventory/folder-definitions' && method === 'POST') return { module: 'inventory', actions: ['view', 'create'] };
  if (/^\/connect(?:\/|$)/.test(path)) {
    if (['GET', 'HEAD'].includes(method)) return { module: 'automation', actions: ['view'] };
    if (method === 'DELETE') return { module: 'automation', actions: ['view', 'delete'] };
    return { module: 'automation', actions: ['view', 'edit'] };
  }
  if (['/inventory/bulk/preview', '/inventory/bulk/apply'].includes(path)) return { module: 'inventory', actions: ['view', 'edit'] };
  if (path.startsWith('/inventory-pdf/bulk/')) return { module: 'inventory', actions: ['view', 'edit'] };
  if (/^\/inventory-pdf(?:\/|$)/.test(path)) {
    if (method === 'GET' || method === 'HEAD') return { module: 'inventory', actions: ['view'] };
    if (method === 'POST') return { module: 'inventory', actions: ['view', 'create'] };
    if (method === 'PATCH') return { module: 'inventory', actions: ['view', 'edit'] };
    if (method === 'DELETE') return { module: 'inventory', actions: ['view', 'delete'] };
    return null;
  }
  if (path === '/inventory/owners' && method === 'GET') return { module: 'inventory', actions: ['view', 'assign'] };
  if (['/inventory/:id/owner/review', '/inventory/:id/owner/accept'].includes(path) && method === 'POST')
    return { module: 'inventory', actions: ['view', 'edit'] };
  if (path === '/inventory/:id/owner' && method === 'PATCH') return { module: 'inventory', actions: ['view', 'assign'] };
  if (path === '/inventory/assignees' && method === 'GET') return { module: 'inventory', actions: ['assign'] };
  if (method === 'POST' && /^\/assistant\/(chat|cancel|confirm|transcribe|inbox-draft)$/.test(path))
    return { module: 'assistant', actions: [path.endsWith('/confirm') ? 'edit' : 'view'] };
  if (!module || ['legacy', 'legacy_ai', 'assistant', 'today', 'consumer'].includes(module)) return null;
  if (path === '/broker/connectors' && ['GET', 'HEAD'].includes(method)) return { module: 'automation', actions: ['connection_status'] };
  if (method === 'POST' && /^\/broker\/connectors\/(housing_api|email_inbox)\/sync$/.test(path)) return { module: 'automation', actions: ['sync'] };
  if (/^\/(?:broker\/(?:connectors|integrations|portal-pack|whatsapp)|messaging\/gmail|whatsapp\/connect)(?:\/|$)/.test(path)) return null;
  if (/^\/broker\/profile(?:\/|$)/.test(path)) return null;
  if (path === '/broker/team' && method !== 'GET') return null;
  if (['/leads/:id/assignment/accept', '/leads/:id/assignment/decline'].includes(path) && method === 'POST') return { module: 'leads', actions: ['view'] };
  if (path === '/leads/assignees' && method === 'GET') return { module: 'leads', actions: ['assign'] };
  if (module === 'leads' && method === 'POST' && /\/(activities|ai)$/.test(path)) return { module, actions: ['edit'] };
  if (path === '/broker-requirements/:id/convert' && method === 'POST') return { module, actions: ['edit'] };
  if (/^\/(leads|broker-requirements)\/:id\/matches$/.test(path) && method === 'GET') return { module: 'leads', actions: ['view'] };
  if (method === 'POST' && ['/broker/owners/:id/listings/:listingid', '/broker/owners/:id/inventory/:inventoryid'].includes(path))
    return { module: 'owners', actions: ['view', 'edit'] };
  if (path === '/broker/tenancies/:id/operations' && method === 'POST') return { module: 'owners', actions: ['view', 'edit'] };
  if (path === '/broker/tenancies/:id/operations/:operationid' && method === 'PATCH') return { module: 'owners', actions: ['view', 'edit'] };
  if (path === '/broker/tenancies/:id' && method === 'PATCH' && body?.status === 'ENDED')
    return { module: 'owners', actions: Object.keys(body).some((key) => key !== 'status') ? ['view', 'edit', 'delete'] : ['view', 'delete'] };
  if (path === '/broker/invoices/:id' && method === 'PATCH' && body?.status === 'CANCELLED')
    return { module: 'deals', actions: Object.keys(body).some((key) => key !== 'status') ? ['view', 'edit', 'delete'] : ['view', 'delete'] };
  if (path === '/deals/:id' && method === 'PATCH' && body?.status === 'CANCELLED')
    return { module: 'deals', actions: Object.keys(body).some((key) => key !== 'status') ? ['view', 'edit', 'delete'] : ['view', 'delete'] };
  if (['/deals/:id/documents', '/deals/:id/documents/upload'].includes(path))
    return { module: 'deals', actions: ['GET', 'HEAD'].includes(method) ? ['view'] : ['view', 'edit'] };
  if (path === '/deals/property-options' || path === '/deals/:id/documents/:documentid/preview') return { module: 'deals', actions: ['view'] };
  if (path === '/broker/invoices/:id/reminders/:attemptid/review' && method === 'POST') return { module: 'deals', actions: ['view', 'edit'] };
  if (path === '/broker/invoices/:id/payments' && ['GET', 'HEAD', 'POST'].includes(method))
    return { module: 'deals', actions: ['GET', 'HEAD'].includes(method) ? ['view'] : ['view', 'edit'] };
  if (path === '/broker/invoices/:id/payment-proof-upload' && method === 'POST') return { module: 'deals', actions: ['view', 'edit'] };
  if (/^\/broker\/invoices\/:id\/payments\/:paymentid\/(verify|reject|void)$/.test(path) && method === 'POST')
    return { module: 'deals', actions: ['view', 'edit'] };
  if (path.startsWith('/whatsapp/broadcast')) {
    if (method === 'GET') return { module: 'inbox', actions: ['view'] };
    if (path.endsWith('/preview') || path.endsWith('/queue') || path.endsWith('/retry-billing')) return { module: 'inbox', actions: ['view', 'send'] };
    if (method === 'DELETE') return { module: 'inbox', actions: ['view', 'delete'] };
    if (method === 'PATCH') return { module: 'inbox', actions: ['view', 'edit'] };
    return { module: 'inbox', actions: ['view', 'create'] };
  }
  if (path === '/whatsapp/status' && method === 'GET') return { module: 'inbox', actions: ['view'] };

  let actions: DelegatedAction[];
  if (/(^|\/)(export|download|reports?)(\/|$)/.test(path)) actions = ['export'];
  else if (method === 'GET' || method === 'HEAD') actions = ['view'];
  else if (/\/(resolve-lead|sync|read)$/.test(path) && module === 'inbox') actions = ['edit'];
  else if (/(^|\/)(review|approve|verify)(\/|$)/.test(path) || (module === 'kyc' && method === 'PATCH')) actions = ['approve'];
  else if (/(^|\/)(assign|assignees)(\/|$)/.test(path)) actions = ['assign'];
  else if (/(^|\/)(publish|withdraw)(\/|$)/.test(path)) actions = ['publish'];
  else if (/(^|\/)(send|share|reply)(\/|$)/.test(path)) actions = ['send'];
  // Bulk requests support several different mutations in one endpoint.
  else if (path === '/inventory/bulk') actions = ['create', 'assign'];
  else if (path === '/leads/bulk') {
    if (!body?.action || !['assign', 'stage', 'tag', 'delete'].includes(body.action)) return null;
    actions = [body.action === 'assign' ? 'assign' : body.action === 'delete' ? 'delete' : 'edit'];
  } else if (method === 'DELETE' || /\/(archive|remove)$/.test(path)) actions = ['delete'];
  else if (path === '/inventory/bulk/update') actions = ['edit', 'publish'];
  else if (method === 'PATCH' || method === 'PUT' || /\/(restore|update)$/.test(path)) actions = ['edit'];
  else if (method === 'POST') actions = ['create'];
  else return null;
  return { module, actions };
}
