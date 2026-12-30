/**
 * meme 生成管线
 * 统一处理输入解析、自动补全与后端生成调用
 */

import { loggerOf } from "@chatluna/utils";
import type { Context } from "cordis";
import { h, type Session } from "@satorijs/core";
import type {} from "koishi";
import type { Config } from "../../config";
import { applyAutoFillPolicy } from "../../domain/policy";
import { MemeBackendClient } from "../../backend";
import { parseCommandInput } from "../parse";
import {
  getBotAvatarImage,
  getMentionedAvatarImages,
  getMentionedTargetDisplayName,
  getSenderAvatarImage,
  resolveSenderDisplayName,
} from "../../utils/avatar";
import { mapRuntimeErrorMessage } from "./errors";

export type PreparedImages = Awaited<
  ReturnType<typeof parseCommandInput>
>["images"];
export type PreparedAvatarImage = NonNullable<
  Awaited<ReturnType<typeof getSenderAvatarImage>>
>;

export function buildRandomConfig(config: Config): Config {
  return {
    ...config,
    autoUseAvatarWhenMinImagesOneAndNoImage: true,
    autoFillOneMissingImageWithAvatar: true,
    autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
  };
}

export async function handleGenerate(
  ctx: Context,
  session: Session,
  client: MemeBackendClient,
  config: Config,
  key: string,
  texts: string[],
): Promise<string | ReturnType<typeof h.image>> {
  try {
    loggerOf(ctx).info("meme trigger key: %s", key);
    const parsedInput = await parseCommandInput(ctx, session, texts, config);
    const senderName = await resolveSenderDisplayName(session);
    const groupNicknameEnabled = config.autoUseGroupNicknameWhenNoDefaultText;
    const targetDisplayName = await getMentionedTargetDisplayName(session);
    const subjectName = targetDisplayName || senderName;
    const groupNicknameText = groupNicknameEnabled ? subjectName : undefined;
    const senderAvatarImage = await getSenderAvatarImage(
      ctx,
      session,
      config.timeoutMs,
    );
    const mentionedAvatarImages = await getMentionedAvatarImages(
      ctx,
      session,
      config.timeoutMs,
    );
    const botAvatarImage = await getBotAvatarImage(
      ctx,
      session,
      config.timeoutMs,
    );
    return await handleGenerateWithPreparedInput(
      client,
      config,
      key,
      parsedInput.texts,
      parsedInput.images,
      senderAvatarImage,
      mentionedAvatarImages,
      botAvatarImage,
      senderName,
      groupNicknameText,
      undefined,
      subjectName,
    );
  } catch (error) {
    const runtimeMessage = mapRuntimeErrorMessage(error);
    if (config.disableErrorReplyToPlatform) {
      loggerOf(ctx).warn("meme.generate failed: %s", runtimeMessage);
      return "";
    }
    return runtimeMessage;
  }
}

export async function handleGenerateWithPreparedInput(
  client: MemeBackendClient,
  config: Config,
  key: string,
  texts: string[],
  images: PreparedImages,
  senderAvatarImage?: PreparedAvatarImage,
  mentionedAvatarImages: PreparedImages = [],
  botAvatarImage?: PreparedAvatarImage,
  senderName?: string,
  groupNicknameText?: string,
  preferredTextSource?: "template-default" | "user-nickname",
  subjectName?: string,
): Promise<ReturnType<typeof h.image>> {
  const info = await client.getInfo(key);
  const finalInput = applyAutoFillPolicy({
    texts,
    images,
    params: info.params_type,
    config,
    senderAvatarImage,
    mentionedAvatarImages,
    botAvatarImage,
    senderName,
    groupNicknameText,
    subjectName,
    preferredTextSource,
  });

  const result = await client.generate(
    key,
    finalInput.images,
    finalInput.texts,
    {},
  );
  return h.image(Buffer.from(result.buffer), result.mimeType);
}
