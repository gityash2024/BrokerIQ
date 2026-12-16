import { z } from 'zod';
import { IntegrationFailedException } from '../../common/exceptions';

export const EMSIGNER = 'emsigner';
const CONNECTION_TIMEOUT_MS = 12_000;
const MAX_DOCUMENT_BYTES = 6_000_000;
const credentialsSchema = z.object({
  mode: z.enum(['sandbox', 'live']),
  appName: z.string().min(1).max(200),
  appSecret: z.string().min(1).max(512),
  userToken: z.string().min(1).max(4096),
  userName: z.string().email().max(254),
});
const envelopeSchema = z.object({ IsSuccess: z.literal(true), Response: z.unknown() });
const positiveId = z.number().int().positive().safe();
const workflowSchema = z.object({
  WorkflowId: positiveId,
  ReferenceNo: z.string(),
  WorkflowStatus: z.string(),
  NoOfDocuments: z.literal(1),
  DocumentInfo: z.array(z.unknown()).length(1),
});

const error = (message: string) => new IntegrationFailedException(EMSIGNER, message);
const modeUrl = { sandbox: 'https://demoapi.emsigner.com/api/', live: 'https://api.emsigner.com/api/' } as const;
type Method = 'ValidateLogin' | 'InitiateAndSign' | 'GetWorkflowInfo' | 'RecallWorkflow' | 'DownloadWorkflowDocuments';
type StoredWorkflow = { id: number; reference: string };

export class EmSignerClient {
  private readonly credentials: z.infer<typeof credentialsSchema>;
  readonly mode: 'sandbox' | 'live';

  constructor(values: Record<string, unknown>) {
    const parsed = credentialsSchema.safeParse(values);
    if (!parsed.success) throw error('Review the emSigner connection settings.');
    this.credentials = parsed.data;
    this.mode = parsed.data.mode;
  }

  async connect() {
    const { appName, appSecret, userToken } = this.credentials;
    const response = await this.post('ValidateLogin', {}, { AppName: appName, SecretKey: appSecret, Authtoken: userToken });
    const parsed = z.object({ AuthToken: z.string().min(1).max(8192) }).safeParse(response);
    if (!parsed.success) throw error('emSigner returned an invalid login response.');
    return new EmSignerSession((method, body) =>
      this.post(method, body, { Authorization: 'Bearer ' + parsed.data.AuthToken, UserName: this.credentials.userName }),
    );
  }

  private async post(operation: Method, body: object, headers: Record<string, string>): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(modeUrl[this.mode] + operation, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(CONNECTION_TIMEOUT_MS),
        headers: { ...headers, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw error('emSigner could not be reached. Check the connection and refresh status.');
    }
    if (!response.ok) throw error(`emSigner returned HTTP ${response.status}. Check the connection or refresh status.`);
    const parsed = envelopeSchema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success || parsed.data.Response === undefined) throw error('emSigner did not confirm this operation.');
    return parsed.data.Response;
  }
}

export class EmSignerSession {
  constructor(private readonly post: (operation: Exclude<Method, 'ValidateLogin'>, body: object) => Promise<unknown>) {}

  async initiate(pdf: Buffer, reference: string, emails: [string, string], signaturePage: number) {
    if (pdf.length > MAX_DOCUMENT_BYTES || !pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw error('Invalid agreement PDF for signing.');
    const result = await this.post('InitiateAndSign', [
      {
        DocumentName: 'BrokerIQ-rent-agreement.pdf',
        FileData: pdf.toString('base64'),
        ReferenceNo: reference,
        SigningType: 1,
        TemplateId: 0,
        Signatories: emails.map((email, index) => ({
          Coordinates: [{ PageNumber: String(signaturePage), Height: 55, Width: 180, Left: 56 + index * 258, Top: 170 }],
          EmailId: email,
          MailSendingOptions: 0,
          ModeofAuthentication: 0,
          Page: 'CURRENT',
          SignerType: 1,
          ModeOfSignature: '3',
        })),
      },
    ]);
    const bound = z.object({ WorkflowId: positiveId, ReferenceNo: z.string().nullable().optional(), Status: z.literal(true) }).safeParse(result);
    if (!bound.success || (bound.data.ReferenceNo != null && bound.data.ReferenceNo !== reference))
      throw error('emSigner did not confirm the agreement workflow. Refresh status before retrying.');
    return { id: bound.data.WorkflowId, reference };
  }

  async workflow(reference: string, workflowId?: number) {
    const result = workflowSchema.safeParse(await this.post('GetWorkflowInfo', { WorkflowId: workflowId ?? 0, ReferenceNo: reference, ParentDocumentId: 0 }));
    if (!result.success || result.data.ReferenceNo !== reference || (workflowId && result.data.WorkflowId !== workflowId))
      throw error('emSigner workflow does not match this agreement.');
    return { id: result.data.WorkflowId, reference, status: result.data.WorkflowStatus.trim().toLowerCase(), document: result.data.DocumentInfo[0] };
  }

  async recall(workflow: StoredWorkflow) {
    const result = await this.post('RecallWorkflow', { WorkflowId: workflow.id, ReferenceNo: workflow.reference, Remarks: 'BrokerIQ agreement superseded' });
    if (result !== true) throw error('emSigner did not confirm withdrawal. Refresh status before saving a new version.');
  }

  async download(workflow: StoredWorkflow, document: unknown) {
    const documentId = z.object({ DocumentId: positiveId }).safeParse(document);
    if (!documentId.success) throw error('emSigner did not return the signed document identity.');
    const result = z
      .object({
        WorkflowId: positiveId,
        ReferenceNo: z.string(),
        FileList: z.array(z.union([z.string(), z.object({ FileData: z.string() }).transform((value) => value.FileData)])).length(1),
      })
      .safeParse(
        await this.post('DownloadWorkflowDocuments', {
          WorkFlowId: workflow.id,
          DocumentId: documentId.data.DocumentId,
          ReferenceNo: workflow.reference,
          IsMerged: false,
        }),
      );
    if (!result.success || result.data.WorkflowId !== workflow.id || result.data.ReferenceNo !== workflow.reference)
      throw error('emSigner download does not match this agreement.');
    const content = result.data.FileList[0]!;
    if (content.length > Math.ceil((MAX_DOCUMENT_BYTES * 4) / 3) + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content))
      throw error('emSigner returned an invalid signed PDF.');
    const pdf = Buffer.from(content, 'base64');
    if (pdf.length > MAX_DOCUMENT_BYTES || !pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw error('emSigner returned an invalid signed PDF.');
    return pdf;
  }
}
