/**
 * 自动补全策略
 * 根据配置与模板约束决定文本和图片补全行为
 */

import type { Config, EmptyTextAutoFillRule } from "../config";
import type { GenerateImageInput, MemeParamsType } from "../types";

export interface AutoFillInput {
  texts: string[];
  images: GenerateImageInput[];
  params: MemeParamsType;
  config: Config;
  senderAvatarImage?: GenerateImageInput;
  mentionedAvatarImages?: GenerateImageInput[];
  botAvatarImage?: GenerateImageInput;
  senderName?: string;
  groupNicknameText?: string;
  /**
   * 头像主体（被@者，否则发送者）的昵称，替换默认文案里的 `{name}`；缺省时用 senderName。
   * 用户自带图片时图中人物未知，与后端一致替换为空串。
   */
  subjectName?: string;
  preferredTextSource?: EmptyTextAutoFillRule["source"];
}

export interface AutoFillResult {
  texts: string[];
  images: GenerateImageInput[];
  selectedTextSource?: EmptyTextAutoFillRule["source"] | "group-nickname";
}

function isSameImage(
  left?: GenerateImageInput,
  right?: GenerateImageInput,
): boolean {
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.mimeType !== right.mimeType) return false;
  if (left.data.length !== right.data.length) return false;
  for (let index = 0; index < left.data.length; index += 1) {
    if (left.data[index] !== right.data[index]) return false;
  }
  return true;
}

function getRuleWeight(rule: EmptyTextAutoFillRule): number {
  if (!rule.enabled) return 0;
  if (!Number.isFinite(rule.weight)) return 0;
  return Math.max(0, rule.weight);
}

function chooseRuleByWeight(
  rules: EmptyTextAutoFillRule[],
): EmptyTextAutoFillRule | undefined {
  const weightedRules = rules
    .map((rule) => ({ rule, weight: getRuleWeight(rule) }))
    .filter((item) => item.weight > 0);

  if (weightedRules.length === 0) return undefined;

  const totalWeight = weightedRules.reduce((sum, item) => sum + item.weight, 0);
  const randomValue = Math.random() * totalWeight;

  let accumulated = 0;
  for (const item of weightedRules) {
    accumulated += item.weight;
    if (randomValue < accumulated) return item.rule;
  }

  return weightedRules[weightedRules.length - 1]?.rule;
}

// 后端部分模板的默认文案是待 format 的模板串（together 的 `一起玩{name}吧！`、
// safe_sense 的 `{ta}`），后端只在未收到文字时才替换；插件把默认文案当文字发送，
// 必须先按后端规则替换，否则占位符会原样画进图里。
const DEFAULT_TEXT_PLACEHOLDER = /\{(name|ta)\}/g;

function fillDefaultTextPlaceholders(text: string, subjectName?: string): string {
  return text.replace(DEFAULT_TEXT_PLACEHOLDER, (_, key: string) =>
    // 后端无用户信息时 name 取空串、ta 取「它」，这里同样没有性别信息。
    key === "name" ? (subjectName?.trim() ?? "") : "它",
  );
}

function getTemplateDefaultTexts(
  params: MemeParamsType,
  subjectName?: string,
): string[] {
  return params.default_texts
    .filter(Boolean)
    .map((text) => fillDefaultTextPlaceholders(text, subjectName));
}

function getUserNicknameText(
  params: MemeParamsType,
  senderName?: string,
  subjectName?: string,
): string[] {
  const trimmedName = senderName?.trim();
  if (!trimmedName) return [];
  if (params.min_texts <= 1) return [trimmedName];

  // 多段模板（如奖状）首段多为人名：昵称替换首段，其余沿用默认文案；
  // 默认文案不足以凑满最少段数时视为该来源不可用。
  const texts = [
    trimmedName,
    ...getTemplateDefaultTexts(params, subjectName).slice(1),
  ];
  return texts.length >= params.min_texts ? texts : [];
}

function getSourceTexts(
  source: EmptyTextAutoFillRule["source"],
  params: MemeParamsType,
  senderName?: string,
  subjectName?: string,
): string[] {
  if (source === "template-default") {
    return getTemplateDefaultTexts(params, subjectName);
  }

  return getUserNicknameText(params, senderName, subjectName);
}

function choosePreferredRule(
  rules: EmptyTextAutoFillRule[],
  preferredSource?: EmptyTextAutoFillRule["source"],
): EmptyTextAutoFillRule | undefined {
  if (!preferredSource) return undefined;
  const preferredRule = rules.find(
    (rule) => rule.source === preferredSource && getRuleWeight(rule) > 0,
  );
  return preferredRule;
}

function resolveEmptyTexts(
  params: MemeParamsType,
  config: Config,
  senderName?: string,
  groupNicknameText?: string,
  preferredTextSource?: EmptyTextAutoFillRule["source"],
  subjectName?: string,
): {
  texts: string[];
  selectedTextSource?: EmptyTextAutoFillRule["source"] | "group-nickname";
} {
  if (params.max_texts <= 0) return { texts: [] };

  const selectedRule =
    choosePreferredRule(config.emptyTextAutoFillRules, preferredTextSource) ||
    chooseRuleByWeight(config.emptyTextAutoFillRules);

  if (selectedRule) {
    const selectedTexts = getSourceTexts(
      selectedRule.source,
      params,
      senderName,
      subjectName,
    );
    if (selectedTexts.length > 0) {
      return {
        texts: selectedTexts,
        selectedTextSource: selectedRule.source,
      };
    }
  }

  const fallbackRules = config.emptyTextAutoFillRules.filter(
    (rule) => getRuleWeight(rule) > 0 && rule.source !== selectedRule?.source,
  );

  for (const rule of fallbackRules) {
    const fallbackTexts = getSourceTexts(
      rule.source,
      params,
      senderName,
      subjectName,
    );
    if (fallbackTexts.length > 0) {
      return {
        texts: fallbackTexts,
        selectedTextSource: rule.source,
      };
    }
  }

  const hasTemplateDefaultTexts = getTemplateDefaultTexts(params).length > 0;
  if (
    config.autoUseGroupNicknameWhenNoDefaultText &&
    !hasTemplateDefaultTexts &&
    params.min_texts <= 1
  ) {
    const groupNickname = groupNicknameText?.trim();
    if (groupNickname) {
      return {
        texts: [groupNickname],
        selectedTextSource: "group-nickname",
      };
    }
  }

  return { texts: [] };
}

function getMentionedAvatarCandidates(
  input: AutoFillInput,
  limit: number,
): GenerateImageInput[] {
  const mentionedAvatarImages = (input.mentionedAvatarImages ?? []).slice(
    0,
    limit,
  );
  if (mentionedAvatarImages.length === 0) return [];

  if (
    mentionedAvatarImages.length === 1 &&
    input.senderAvatarImage &&
    input.botAvatarImage &&
    isSameImage(input.senderAvatarImage, mentionedAvatarImages[0])
  ) {
    return [input.senderAvatarImage, input.botAvatarImage].slice(0, limit);
  }

  return mentionedAvatarImages;
}

export function applyAutoFillPolicy(input: AutoFillInput): AutoFillResult {
  const texts = input.texts.filter(Boolean);
  const images = [...input.images];

  let selectedTextSource:
    | EmptyTextAutoFillRule["source"]
    | "group-nickname"
    | undefined;

  const shouldAutoFillTexts =
    texts.length === 0 || texts.length < input.params.min_texts;

  if (shouldAutoFillTexts) {
    const resolved = resolveEmptyTexts(
      input.params,
      input.config,
      input.senderName,
      input.groupNicknameText,
      input.preferredTextSource,
      input.images.length > 0 ? undefined : input.subjectName ?? input.senderName,
    );

    // 已有部分文字时按段位补齐缺额：用户写了首段，就从第二段默认文案接着补，
    // 避免默认首段错位到后面；补全来源段数不够按位补时再从头取。
    const missingCount = Math.max(0, input.params.min_texts - texts.length);
    const positionalTexts = resolved.texts.slice(
      texts.length,
      input.params.min_texts,
    );
    const fallbackTexts =
      texts.length === 0
        ? resolved.texts
        : positionalTexts.length === missingCount
          ? positionalTexts
          : resolved.texts.slice(0, missingCount);

    if (fallbackTexts.length > 0) {
      texts.push(...fallbackTexts);
      selectedTextSource = resolved.selectedTextSource;
    }
  }

  const minImages = input.params.min_images;
  const maxImages = input.params.max_images;
  const userImageCount = images.length;

  if (
    input.config.autoUseAvatarWhenMinImagesOneAndNoImage &&
    minImages === 1 &&
    userImageCount === 0
  ) {
    const mentionedCandidates = getMentionedAvatarCandidates(input, maxImages);
    if (mentionedCandidates.length > 0) {
      images.push(...mentionedCandidates);
      return { texts, images, selectedTextSource };
    }

    if (
      input.senderAvatarImage &&
      input.botAvatarImage &&
      maxImages >= 2 &&
      input.config.autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage
    ) {
      images.push(input.senderAvatarImage, input.botAvatarImage);
      return { texts, images, selectedTextSource };
    }

    if (input.senderAvatarImage) {
      images.push(input.senderAvatarImage);
      return { texts, images, selectedTextSource };
    }
  }

  if (
    input.config.autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage &&
    minImages === 2 &&
    userImageCount === 0
  ) {
    const mentionedCandidates = getMentionedAvatarCandidates(input, maxImages);
    if (mentionedCandidates.length >= 2) {
      images.push(...mentionedCandidates);
      return { texts, images, selectedTextSource };
    }

    if (mentionedCandidates.length === 1 && input.senderAvatarImage) {
      images.push(input.senderAvatarImage, mentionedCandidates[0]);
      return { texts, images, selectedTextSource };
    }

    if (mentionedCandidates.length === 1 && input.botAvatarImage) {
      images.push(mentionedCandidates[0], input.botAvatarImage);
      return { texts, images, selectedTextSource };
    }

    if (input.senderAvatarImage && input.botAvatarImage) {
      images.push(input.senderAvatarImage, input.botAvatarImage);
      return { texts, images, selectedTextSource };
    }
  }

  const missing = minImages - userImageCount;

  if (
    input.config.autoFillOneMissingImageWithAvatar &&
    userImageCount > 0 &&
    missing === 1 &&
    input.senderAvatarImage
  ) {
    images.push(input.senderAvatarImage);
  }

  return { texts, images, selectedTextSource };
}
