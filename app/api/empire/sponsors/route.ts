import { toWorkerStream } from "@/lib/worker-streams";
import {originalSponsors} from "../../../../lib/original-sponsors";
import {
  apiError,
  assertRequestSize,
  cleanText,
  getEmpireDatabase,
  getRuntimeEnv,
  hasEmpireAccess,
  MULTIPART_BODY_LIMIT_BYTES,
  readJson,
  sameOrigin,
  unauthorized,
} from "../_server";

const allowedImageTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

type SponsorRow = {
  id: number;
  title: string;
  description: string;
  website: string;
  logo_object_key: string;
  logo_file_name: string;
  logo_content_type: string;
  created_at: string;
};

function mapSponsor(sponsor: SponsorRow) {
  return {
    id: sponsor.id,
    title: sponsor.title,
    description: sponsor.description,
    website: sponsor.website,
    logoUrl: sponsor.logo_object_key ? `/api/empire/sponsors/logo?id=${sponsor.id}&v=${encodeURIComponent(sponsor.created_at)}` : "",
    createdAt: sponsor.created_at,
  };
}

function readWebsite(value: FormDataEntryValue | null) {
  const raw = cleanText(value, 300);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

function readImage(value: FormDataEntryValue | null) {
  return value && typeof value !== "string" && value.size > 0 ? value : null;
}

function validatedImage(file: File | null) {
  if (!file) return null;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const contentType = allowedImageTypes[extension];
  if (!contentType || file.size > 4 * 1024 * 1024) return null;
  const safeName =
    file.name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-120) || `sponsor-logo.${extension}`;
  return { safeName, contentType, objectKey: `empire/sponsors/${crypto.randomUUID()}-${safeName}` };
}

export async function GET() {
  try {
    const db = await getEmpireDatabase();
    const result = await db
      .prepare(
        "SELECT id, title, description, website, logo_object_key, logo_file_name, logo_content_type, created_at FROM empire_sponsors ORDER BY created_at DESC, id DESC",
      )
      .all<SponsorRow>();
    const ready=await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='empire_hidden_sponsors'").first();
    const hidden=ready?(await db.prepare('SELECT id FROM empire_hidden_sponsors').all<{id:number}>()).results:[];
    const originals=originalSponsors.map((item,index)=>({id:-(index+1),title:item.name,description:item.strapline,website:item.website,logoUrl:item.image,createdAt:''})).filter(item=>!hidden.some((row:{id:number})=>row.id===item.id));
    return Response.json(
      { sponsors: [...originals,...(result.results ?? []).map(mapSponsor)] },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    assertRequestSize(request, MULTIPART_BODY_LIMIT_BYTES);
    const form = await request.formData();
    const title = cleanText(form.get("title"), 160);
    const description = cleanText(form.get("description"), 500);
    const websiteInput = form.get("website");
    const website = readWebsite(websiteInput);
    const file = readImage(form.get("logo"));
    const image = validatedImage(file);
    if (!title || !description) {
      return Response.json({ error: "Enter a sponsor name and short description." }, { status: 400 });
    }
    if (cleanText(websiteInput, 300) && !website) {
      return Response.json({ error: "Enter a valid website address starting with https:// or http://." }, { status: 400 });
    }
    if (file && !image) {
      return Response.json({ error: "Choose a JPG, PNG or WebP logo no larger than 4MB." }, { status: 400 });
    }
    const bucket = image ? (await getRuntimeEnv()).BUCKET : undefined;
    if (image && !bucket) return Response.json({ error: "Image storage is not available yet." }, { status: 503 });
    if (image && file && bucket) {
      await bucket.put(image.objectKey, toWorkerStream(file.stream()), {
        httpMetadata: { contentType: image.contentType, contentDisposition: `inline; filename="${image.safeName}"` },
      });
    }
    const logo = { objectKey: image?.objectKey ?? "", safeName: image?.safeName ?? "", contentType: image?.contentType ?? "" };
    const createdAt = new Date().toISOString();
    try {
      const db = await getEmpireDatabase();
      const result = await db
        .prepare(
          "INSERT INTO empire_sponsors (title, description, website, logo_object_key, logo_file_name, logo_content_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(title, description, website, logo.objectKey, logo.safeName, logo.contentType, createdAt)
        .run();
      return Response.json(
        {
          sponsor: mapSponsor({
            id: Number(result.meta.last_row_id), title, description, website,
            logo_object_key: logo.objectKey, logo_file_name: logo.safeName,
            logo_content_type: logo.contentType, created_at: createdAt,
          }),
        },
        { status: 201 },
      );
    } catch (error) {
      try { if (image && bucket) await bucket.delete(image.objectKey); } catch (cleanupError) { console.error("Empire sponsor cleanup failed", cleanupError); }
      throw error;
    }
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: Request) {
  if (!(await hasEmpireAccess(request, true))) return unauthorized();
  if (!sameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    const input = await readJson(request);
    const id = Number(input.id);
    if (!Number.isInteger(id)) return Response.json({ error: "Choose a valid sponsor." }, { status: 400 });
    const db = await getEmpireDatabase();
    if(id<0){
      if(!originalSponsors[-id-1])return Response.json({error:'Sponsor not found.'},{status:404});
      await db.prepare('CREATE TABLE IF NOT EXISTS empire_hidden_sponsors(id INTEGER PRIMARY KEY)').run();
      await db.prepare('INSERT OR IGNORE INTO empire_hidden_sponsors(id) VALUES(?)').bind(id).run();
      return Response.json({removed:true});
    }
    const current = await db
      .prepare("SELECT logo_object_key FROM empire_sponsors WHERE id = ?")
      .bind(id)
      .first<{ logo_object_key: string }>();
    if (!current) return Response.json({ error: "Sponsor not found." }, { status: 404 });
    await db.prepare("DELETE FROM empire_sponsors WHERE id = ?").bind(id).run();
    try {
      const { BUCKET } = await getRuntimeEnv();
      if (BUCKET && current.logo_object_key) await BUCKET.delete(current.logo_object_key);
    } catch (error) {
      console.error("Empire sponsor cleanup failed", error);
    }
    return Response.json({ removed: true });
  } catch (error) {
    return apiError(error);
  }
}
