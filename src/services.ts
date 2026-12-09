import { randomUUID } from "node:crypto";
import { supabase } from "../supabase.ts";

export async function getList(id: string) {
    const { data, error } = await supabase.from("list").select("*, wishes(*)").order(
        "bought_by",
        {
            referencedTable: "wishes",
            ascending: false,
        },
    ).eq("id", id).maybeSingle();

    if (error) {
        console.error(error)
        return null
    }

    return data;
}

export async function getGroup(id: string) {
    const { data, error } = await supabase
        .from("group")
        .select("id, title, created_at, list(id, title, user, created_at, groupId, wishes(id, bought_by))")
        .order(
            "created_at",
            {
                referencedTable: "list",
                ascending: false,
            },
        )
        .eq("id", id)
        .maybeSingle();

    if (error) {
        console.error(error)
        return null
    }

    return data;
}

export async function createGroup({ title }: { title: string }) {
    const { data, error } = await supabase.from("group").insert({
        title,
    }).select("*").single();

    if (error) {
        console.error("createGroup error:", error);
        return null;
    }

    return data;
}

export async function updateGroup(id: string, { title }: { title: string }) {
    const { data, error } = await supabase.from("group").update({
        title,
    }).eq("id", id).select("*").single();

    if (error) {
        console.error("updateGroup error:", error);
        return null;
    }

    return data;
}

export async function updateList(id: string, { title }: { title: string }) {
    const { data, error } = await supabase.from("list").update({
        title,
    }).eq("id", id).select("*").single();

    if (error) {
        console.error("updateList error:", error);
        return null;
    }

    return data;
}

export function parseListId(input: string): string {
    const trimmed = input.trim();
    const match = trimmed.match(/\/list\/([a-zA-Z0-9_-]+)/);
    if (match && match[1]) {
        return match[1];
    }
    return trimmed.split("?")[0].split("#")[0].replace(/\/+$/, "");
}

export async function addListToGroup(groupId: string, rawListId: string) {
    const listId = parseListId(rawListId);

    const { data, error } = await supabase
        .from("list")
        .update({ groupId })
        .eq("id", listId)
        .select("id, title, user, created_at, groupId, wishes(id, bought_by)")
        .maybeSingle();

    if (error) {
        // Postgres FK violation when groupId does not exist
        if (error.code === "23503") {
            return { error: "Group not found" };
        }
        console.error("addListToGroup error:", error);
        return { error: error.message };
    }

    if (!data) {
        return { error: "List not found" };
    }

    return { data };
}

export async function removeListFromGroup(groupId: string, rawListId: string) {
    const listId = parseListId(rawListId);

    const { error } = await supabase
        .from("list")
        .update({ groupId: null })
        .eq("id", listId)
        .eq("groupId", groupId);

    if (error) {
        console.error("removeListFromGroup error:", error);
        return false;
    }

    return true;
}

export async function getWish(listId: string, id: string | number) {
    const numericId = Number(id);
    if (Number.isNaN(numericId)) return null;

    const { data: wish, error } = await supabase.from("wishes").select("*").eq("listId", listId).eq("id", numericId)
        .maybeSingle();

    if (error) {
        console.error(error)
        return null
    }

    return wish;
}

export async function createList({ title, user, groupId }: { title: string; user: string; groupId?: string; }) {
    const { data, error } = await supabase.from("list").insert({
        user,
        title,
        groupId,
    }).select("*").single();

    if (error) {
        console.error(error)
        return null
    }

    return data;
}

export async function deleteList(id: string) {
    const { error: wishesError } = await supabase
        .from("wishes")
        .delete()
        .eq("listId", id);

    if (wishesError) {
        console.error("deleteList wishes error:", wishesError);
        return { error: wishesError.message };
    }

    const { data, error } = await supabase
        .from("list")
        .delete()
        .eq("id", id)
        .select("id")
        .maybeSingle();

    if (error) {
        console.error("deleteList error:", error);
        return { error: error.message };
    }

    if (!data) {
        return { notFound: true };
    }

    return { data };
}

export async function createWish({ url, name, price, comment, listId, picture }: { url?: string, name: string, price: number, comment?: string, listId: string, picture?: string }) {
    const { data, error } = await supabase.from("wishes").insert({
        url,
        name,
        price,
        comment,
        picture,
        listId,
    }).select();

    if (error) {
        console.error(error)
        return null
    }

    return data;
}

export async function updateWish(listId: string, wishId: string | number, body: {
    bought_by?: string | null
    comment?: string | null
    created_at?: string
    name?: string | null
    picture?: string | null
    price?: number | null
    url?: string | null
}) {
    const numericWishId = Number(wishId);
    if (Number.isNaN(numericWishId)) return null;

    const { data, error } = await supabase.from("wishes").update(body).eq("listId", listId).eq(
        "id",
        numericWishId,
    ).select();

    if (error) {
        console.error(error)
        return null
    }

    return data
}

export async function deleteWish(listId: string, wishId: string | number) {
    const numericWishId = Number(wishId);
    if (Number.isNaN(numericWishId)) return null;

    const { data, error } = await supabase.from("wishes").delete().eq("listId", listId).eq(
        "id",
        numericWishId,
    ).select();

    if (error) {
        console.error(error)
        return null
    }

    return data
}

const S3_BUCKET = "cmldocuments";
const REGION = "eu-west-3";

async function loadS3Sdk() {
    const [{ S3Client, PutObjectCommand }, { getSignedUrl }] = await Promise.all([
        import("@aws-sdk/client-s3"),
        import("@aws-sdk/s3-request-presigner"),
    ]);

    const s3Client = new S3Client({
        region: REGION,
        credentials: {
            accessKeyId: Deno.env.get("AWS_ACCESS_KEY_ID") || "",
            secretAccessKey: Deno.env.get("AWS_SECRET_ACCESS_KEY") || "",
        },
    });

    return { s3Client, PutObjectCommand, getSignedUrl };
}

export async function getPresignedUploadUrl(filename: string, contentType: string) {
    const sanitized = (filename || "image.jpg").replace(/[^a-zA-Z0-9.-]/g, "_").slice(-30);
    const key = `${randomUUID()}_${sanitized}`;
    const { s3Client, PutObjectCommand, getSignedUrl } = await loadS3Sdk();

    const command = new PutObjectCommand({
        Bucket: S3_BUCKET,
        Key: key,
        ContentType: contentType || "image/jpeg",
    });

    const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });
    const publicUrl = `https://${S3_BUCKET}.s3.${REGION}.amazonaws.com/${key}`;

    return { uploadUrl, publicUrl };
}

export async function uploadFile(file: File) {
    if (!file) {
        console.warn("No file provided for upload.");
        throw new Error("No file to upload.");
    }

    try {
        const [fileContent, { s3Client, PutObjectCommand }] = await Promise.all([
            file.arrayBuffer(),
            loadS3Sdk(),
        ]);
        const fileBuffer = new Uint8Array(fileContent);
        const sanitized = file.name.replace(/[^a-zA-Z0-9.-]/g, "_").slice(-30);
        const fileName = `${randomUUID()}_${sanitized}`;

        const bucketParams = {
            Bucket: S3_BUCKET,
            Key: fileName,
            Body: fileBuffer,
            ContentType: file.type || "image/jpeg",
        };

        await s3Client.send(new PutObjectCommand(bucketParams));

        return `https://${S3_BUCKET}.s3.${REGION}.amazonaws.com/${fileName}`;
    } catch (error) {
        console.error("Error during file upload:", error);
        throw new Error("Upload failed, please try again.");
    }
}
