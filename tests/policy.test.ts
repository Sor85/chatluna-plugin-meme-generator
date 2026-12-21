/**
 * 自动补全策略单元测试
 * 覆盖默认文本与头像补图的关键分支
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultConfig, type Config } from "../src/config";
import { applyAutoFillPolicy } from "../src/domain/policy";
import type { GenerateImageInput, MemeParamsType } from "../src/types";

const baseConfig: Config = {
  ...defaultConfig,
  baseUrl: "http://127.0.0.1:2233",
  timeoutMs: 10000,
  emptyTextAutoFillRules: [
    { source: "template-default", enabled: true, weight: 100 },
    { source: "user-nickname", enabled: false, weight: 100 },
  ],
  autoUseGroupNicknameWhenNoDefaultText: false,
  renderMemeListAsImage: false,
  allowKeyWithoutPrefixTrigger: false,
  enableRandomDedupeWithinHours: false,
  enableRandomKeywordNotice: false,
  disableErrorReplyToPlatform: false,
};

function makeImage(name: string): GenerateImageInput {
  const seed =
    name.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0) % 256;
  return {
    data: new Uint8Array([seed, (seed + 1) % 256, (seed + 2) % 256]),
    filename: `${name}.png`,
    mimeType: "image/png",
  };
}

function makeParams(overrides: Partial<MemeParamsType> = {}): MemeParamsType {
  return {
    min_images: 0,
    max_images: 9,
    min_texts: 0,
    max_texts: 9,
    default_texts: ["默认文案"],
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("applyAutoFillPolicy", () => {
  it("无文本时可按模板默认文字补全文案", () => {
    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams(),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 100,
          },
          {
            source: "user-nickname",
            enabled: false,
            weight: 100,
          },
        ],
      },
      senderName: "小明",
    });

    expect(result.texts).toEqual(["默认文案"]);
  });

  it("无文本时可按用户昵称补全文案", () => {
    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams(),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: false,
            weight: 100,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 100,
          },
        ],
      },
      senderName: "小明",
    });

    expect(result.texts).toEqual(["小明"]);
  });

  it("无文本且两个来源都关闭时不补全文案", () => {
    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams(),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: false,
            weight: 100,
          },
          {
            source: "user-nickname",
            enabled: false,
            weight: 100,
          },
        ],
      },
      senderName: "小明",
    });

    expect(result.texts).toEqual([]);
  });

  it("无文本且双开时按权重随机分配来源", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.95);

    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams(),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 20,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 80,
          },
        ],
      },
      senderName: "小明",
    });

    expect(result.texts).toEqual(["小明"]);
    randomSpy.mockRestore();
  });

  it("命中昵称来源但昵称为空时回退到模板默认文字", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.95);

    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams(),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 20,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 80,
          },
        ],
      },
      senderName: "",
    });

    expect(result.texts).toEqual(["默认文案"]);
    randomSpy.mockRestore();
  });

  it("多段模板选中昵称来源时昵称替换首段并沿用其余默认文案", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.95);

    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams({
        min_texts: 2,
        max_texts: 2,
        default_texts: ["第一段", "第二段"],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 20,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 80,
          },
        ],
      },
      senderName: "小明",
    });

    expect(result.texts).toEqual(["小明", "第二段"]);
    expect(result.selectedTextSource).toBe("user-nickname");
    randomSpy.mockRestore();
  });

  it("多段模板默认文案不足以凑满最少段数时不使用昵称来源", () => {
    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams({
        min_texts: 3,
        max_texts: 3,
        default_texts: ["第一段"],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          { source: "user-nickname", enabled: true, weight: 100 },
          { source: "template-default", enabled: true, weight: 100 },
        ],
      },
      senderName: "小明",
      preferredTextSource: "user-nickname",
    });

    expect(result.texts).toEqual(["第一段"]);
    expect(result.selectedTextSource).toBe("template-default");
  });

  it("回退来源权重为 0 时不应参与补文案", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.95);

    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams({
        min_texts: 2,
        max_texts: 2,
        default_texts: ["第一段", "第二段"],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 0,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 100,
          },
        ],
      },
    });

    expect(result.texts).toEqual([]);
    expect(result.selectedTextSource).toBeUndefined();
    randomSpy.mockRestore();
  });

  it("模板 max_texts=0 时不应自动补任何文本", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.5);

    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams({
        min_texts: 0,
        max_texts: 0,
        default_texts: ["默认文案"],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 100,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 100,
          },
        ],
      },
      senderName: "小明",
    });

    expect(result.texts).toEqual([]);
    randomSpy.mockRestore();
  });

  it("无默认文案且开启群昵称补文案时可使用群昵称", () => {
    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams({
        min_texts: 1,
        max_texts: 1,
        default_texts: [],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 100,
          },
          {
            source: "user-nickname",
            enabled: false,
            weight: 100,
          },
        ],
        autoUseGroupNicknameWhenNoDefaultText: true,
      },
      senderName: "用户昵称",
      groupNicknameText: "群昵称",
    });

    expect(result.texts).toEqual(["群昵称"]);
    expect(result.selectedTextSource).toBe("group-nickname");
  });

  it("无默认文案且群昵称不可用时回退用户昵称来源", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.95);

    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams({
        min_texts: 1,
        max_texts: 1,
        default_texts: [],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 20,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 80,
          },
        ],
        autoUseGroupNicknameWhenNoDefaultText: true,
      },
      senderName: "用户昵称",
      groupNicknameText: "",
    });

    expect(result.texts).toEqual(["用户昵称"]);
    expect(result.selectedTextSource).toBe("user-nickname");
    randomSpy.mockRestore();
  });

  it("指定 preferredTextSource 时应优先使用指定来源", () => {
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.95);

    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams({
        min_texts: 1,
        max_texts: 1,
        default_texts: ["默认文案"],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 20,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 80,
          },
        ],
      },
      senderName: "用户昵称",
      preferredTextSource: "template-default",
    });

    expect(result.texts).toEqual(["默认文案"]);
    expect(result.selectedTextSource).toBe("template-default");
    randomSpy.mockRestore();
  });

  it("指定 preferredTextSource 命中失败时应回退到可用规则来源", () => {
    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams({
        min_texts: 1,
        max_texts: 1,
        default_texts: ["默认文案"],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 100,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 100,
          },
        ],
      },
      senderName: "",
      preferredTextSource: "user-nickname",
    });

    expect(result.texts).toEqual(["默认文案"]);
    expect(result.selectedTextSource).toBe("template-default");
  });

  it("指定 preferredTextSource 命中失败且规则不可用时可回退群昵称", () => {
    const result = applyAutoFillPolicy({
      texts: [],
      images: [],
      params: makeParams({
        min_texts: 1,
        max_texts: 1,
        default_texts: [],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 100,
          },
          {
            source: "user-nickname",
            enabled: true,
            weight: 100,
          },
        ],
        autoUseGroupNicknameWhenNoDefaultText: true,
      },
      senderName: "",
      groupNicknameText: "群昵称",
      preferredTextSource: "template-default",
    });

    expect(result.texts).toEqual(["群昵称"]);
    expect(result.selectedTextSource).toBe("group-nickname");
  });

  it("用户已提供文本且满足最小数量时不应被群昵称补文案覆盖", () => {
    const result = applyAutoFillPolicy({
      texts: ["123"],
      images: [],
      params: makeParams({
        min_texts: 1,
        max_texts: 1,
        default_texts: [],
      }),
      config: {
        ...baseConfig,
        autoUseGroupNicknameWhenNoDefaultText: true,
      },
      senderName: "用户昵称",
      groupNicknameText: "群昵称",
    });

    expect(result.texts).toEqual(["123"]);
    expect(result.selectedTextSource).toBeUndefined();
  });

  it("用户已提供文本但数量不足时应使用已开启兜底补齐", () => {
    const result = applyAutoFillPolicy({
      texts: ["用户输入"],
      images: [],
      params: makeParams({
        min_texts: 2,
        max_texts: 2,
        default_texts: ["默认1", "默认2"],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          {
            source: "template-default",
            enabled: true,
            weight: 100,
          },
          {
            source: "user-nickname",
            enabled: false,
            weight: 100,
          },
        ],
      },
      senderName: "用户昵称",
    });

    expect(result.texts).toEqual(["用户输入", "默认2"]);
    expect(result.selectedTextSource).toBe("template-default");
  });

  it("多段模板已提供首段时按段位补齐默认文案，不再插入昵称", () => {
    const result = applyAutoFillPolicy({
      texts: ["张三"],
      images: [],
      params: makeParams({
        min_texts: 3,
        max_texts: 4,
        default_texts: ["小王", "优秀学生", "一年一班"],
      }),
      config: {
        ...baseConfig,
        emptyTextAutoFillRules: [
          { source: "user-nickname", enabled: true, weight: 100 },
          { source: "template-default", enabled: true, weight: 100 },
        ],
      },
      senderName: "小明",
      preferredTextSource: "user-nickname",
    });

    expect(result.texts).toEqual(["张三", "优秀学生", "一年一班"]);
  });

  it("min_images=1 且 max_images=2 且无图时若存在两个被@头像应优先补两张被@头像", () => {
    const targetAvatar = makeImage("target-avatar");
    const secondaryTargetAvatar = makeImage("secondary-target-avatar");
    const senderAvatar = makeImage("sender-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 1, max_images: 2 }),
      config: {
        ...baseConfig,
        autoUseAvatarWhenMinImagesOneAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      mentionedAvatarImages: [targetAvatar, secondaryTargetAvatar],
    });

    expect(result.images).toHaveLength(2);
    expect(result.images[0]).toBe(targetAvatar);
    expect(result.images[1]).toBe(secondaryTargetAvatar);
  });

  it("min_images=1 且 max_images=3 且无图时若存在三个被@头像应按顺序补满三张", () => {
    const senderAvatar = makeImage("sender-avatar");
    const targetAvatar = makeImage("target-avatar");
    const secondaryTargetAvatar = makeImage("secondary-target-avatar");
    const thirdTargetAvatar = makeImage("third-target-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 1, max_images: 3 }),
      config: {
        ...baseConfig,
        autoUseAvatarWhenMinImagesOneAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      mentionedAvatarImages: [
        targetAvatar,
        secondaryTargetAvatar,
        thirdTargetAvatar,
      ],
    });

    expect(result.images).toHaveLength(3);
    expect(result.images).toEqual([
      targetAvatar,
      secondaryTargetAvatar,
      thirdTargetAvatar,
    ]);
  });

  it("min_images=1 且 max_images>2 且无图时若存在两个被@头像应优先补两张被@头像", () => {
    const targetAvatar = makeImage("target-avatar");
    const secondaryTargetAvatar = makeImage("secondary-target-avatar");
    const senderAvatar = makeImage("sender-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 1, max_images: 9 }),
      config: {
        ...baseConfig,
        autoUseAvatarWhenMinImagesOneAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      mentionedAvatarImages: [targetAvatar, secondaryTargetAvatar],
    });

    expect(result.images).toHaveLength(2);
    expect(result.images[0]).toBe(targetAvatar);
    expect(result.images[1]).toBe(secondaryTargetAvatar);
  });

  it("min_images=1 且 max_images=2 且无图无被@头像时可自动补发送者与 bot 头像", () => {
    const senderAvatar = makeImage("sender-avatar");
    const botAvatar = makeImage("bot-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 1, max_images: 2 }),
      config: {
        ...baseConfig,
        autoUseAvatarWhenMinImagesOneAndNoImage: true,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      botAvatarImage: botAvatar,
    });

    expect(result.images).toHaveLength(2);
    expect(result.images[0]).toBe(senderAvatar);
    expect(result.images[1]).toBe(botAvatar);
  });

  it("min_images=1 且 max_images=2 且发送者与 bot 补全关闭时仍只补发送者头像", () => {
    const senderAvatar = makeImage("sender-avatar");
    const botAvatar = makeImage("bot-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 1, max_images: 2 }),
      config: {
        ...baseConfig,
        autoUseAvatarWhenMinImagesOneAndNoImage: true,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: false,
      },
      senderAvatarImage: senderAvatar,
      botAvatarImage: botAvatar,
    });

    expect(result.images).toHaveLength(1);
    expect(result.images[0]).toBe(senderAvatar);
  });

  it("min_images=2 且 max_images=3 且无图时若存在三个被@头像应按顺序补满三张", () => {
    const senderAvatar = makeImage("sender-avatar");
    const botAvatar = makeImage("bot-avatar");
    const targetAvatar = makeImage("target-avatar");
    const secondaryTargetAvatar = makeImage("secondary-target-avatar");
    const thirdTargetAvatar = makeImage("third-target-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 2, max_images: 3 }),
      config: {
        ...baseConfig,
        autoUseAvatarWhenMinImagesOneAndNoImage: true,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      mentionedAvatarImages: [
        targetAvatar,
        secondaryTargetAvatar,
        thirdTargetAvatar,
      ],
      botAvatarImage: botAvatar,
    });

    expect(result.images).toHaveLength(3);
    expect(result.images).toEqual([
      targetAvatar,
      secondaryTargetAvatar,
      thirdTargetAvatar,
    ]);
  });

  it("min_images=2 且 max_images=2 且无图时若存在三个被@头像仅使用前两张", () => {
    const senderAvatar = makeImage("sender-avatar");
    const botAvatar = makeImage("bot-avatar");
    const targetAvatar = makeImage("target-avatar");
    const secondaryTargetAvatar = makeImage("secondary-target-avatar");
    const thirdTargetAvatar = makeImage("third-target-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 2, max_images: 2 }),
      config: {
        ...baseConfig,
        autoUseAvatarWhenMinImagesOneAndNoImage: true,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      mentionedAvatarImages: [
        targetAvatar,
        secondaryTargetAvatar,
        thirdTargetAvatar,
      ],
      botAvatarImage: botAvatar,
    });

    expect(result.images).toHaveLength(2);
    expect(result.images).toEqual([targetAvatar, secondaryTargetAvatar]);
  });

  it("min_images=2 且仅有一个被@头像时仍回退补被@与 bot 头像", () => {
    const targetAvatar = makeImage("target-avatar");
    const botAvatar = makeImage("bot-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 2 }),
      config: {
        ...baseConfig,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
      },
      mentionedAvatarImages: [targetAvatar],
      botAvatarImage: botAvatar,
    });

    expect(result.images).toHaveLength(2);
    expect(result.images[0]).toBe(targetAvatar);
    expect(result.images[1]).toBe(botAvatar);
  });

  it("min_images=1 且无图且存在被@头像时优先使用被@头像", () => {
    const senderAvatar = makeImage("sender-avatar");
    const targetAvatar = makeImage("target-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 1 }),
      config: {
        ...baseConfig,
        autoUseAvatarWhenMinImagesOneAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      mentionedAvatarImages: [targetAvatar],
    });

    expect(result.images).toHaveLength(1);
    expect(result.images[0]).toBe(targetAvatar);
  });

  it("已有图片且仅差 1 张时可用头像补齐", () => {
    const avatar = makeImage("avatar");
    const first = makeImage("first");
    const second = makeImage("second");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [first, second],
      params: makeParams({ min_images: 3 }),
      config: {
        ...baseConfig,
        autoFillOneMissingImageWithAvatar: true,
      },
      senderAvatarImage: avatar,
    });

    expect(result.images).toHaveLength(3);
    expect(result.images[2]).toBe(avatar);
  });

  it("已有图片但缺口大于 1 时不补头像", () => {
    const avatar = makeImage("avatar");
    const first = makeImage("first");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [first],
      params: makeParams({ min_images: 3 }),
      config: {
        ...baseConfig,
        autoFillOneMissingImageWithAvatar: true,
      },
      senderAvatarImage: avatar,
    });

    expect(result.images).toHaveLength(1);
  });

  it("min_images=2 且无图时若存在两个被@头像优先使用被@1与被@2", () => {
    const senderAvatar = makeImage("sender-avatar");
    const targetAvatar = makeImage("target-avatar");
    const secondaryTargetAvatar = makeImage("secondary-target-avatar");
    const botAvatar = makeImage("bot-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 2 }),
      config: {
        ...baseConfig,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      mentionedAvatarImages: [targetAvatar, secondaryTargetAvatar],
      botAvatarImage: botAvatar,
    });

    expect(result.images).toHaveLength(2);
    expect(result.images[0]).toBe(targetAvatar);
    expect(result.images[1]).toBe(secondaryTargetAvatar);
  });

  it("min_images=2 且被@头像与发送者头像相同且存在 bot 时应补发送者与 bot", () => {
    const senderAvatar = makeImage("sender-avatar");
    const targetAvatar: GenerateImageInput = {
      data: new Uint8Array(senderAvatar.data),
      filename: "target-avatar.png",
      mimeType: senderAvatar.mimeType,
    };
    const botAvatar = makeImage("bot-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 2 }),
      config: {
        ...baseConfig,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      mentionedAvatarImages: [targetAvatar],
      botAvatarImage: botAvatar,
    });

    expect(result.images).toHaveLength(2);
    expect(result.images[0]).toBe(senderAvatar);
    expect(result.images[1]).toBe(botAvatar);
  });

  it("min_images=2 且无图时可自动补发送者与 bot 头像", () => {
    const senderAvatar = makeImage("sender-avatar");
    const botAvatar = makeImage("bot-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 2 }),
      config: {
        ...baseConfig,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
      botAvatarImage: botAvatar,
    });

    expect(result.images).toHaveLength(2);
    expect(result.images[0]).toBe(senderAvatar);
    expect(result.images[1]).toBe(botAvatar);
  });

  it("min_images=2 且无发送者头像时可回退补被@与 bot 头像", () => {
    const targetAvatar = makeImage("target-avatar");
    const botAvatar = makeImage("bot-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 2 }),
      config: {
        ...baseConfig,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
      },
      mentionedAvatarImages: [targetAvatar],
      botAvatarImage: botAvatar,
    });

    expect(result.images).toHaveLength(2);
    expect(result.images[0]).toBe(targetAvatar);
    expect(result.images[1]).toBe(botAvatar);
  });

  it("min_images=2 且缺少 bot 头像时不自动补图", () => {
    const senderAvatar = makeImage("sender-avatar");

    const result = applyAutoFillPolicy({
      texts: ["a"],
      images: [],
      params: makeParams({ min_images: 2 }),
      config: {
        ...baseConfig,
        autoFillSenderAndBotAvatarsWhenMinImagesTwoAndNoImage: true,
      },
      senderAvatarImage: senderAvatar,
    });

    expect(result.images).toHaveLength(0);
  });

  describe("默认文案占位符", () => {
    const togetherParams = makeParams({
      min_images: 1,
      max_images: 1,
      min_texts: 0,
      max_texts: 1,
      default_texts: ["一起玩{name}吧！"],
    });

    it("{name} 替换为被@者昵称，没有时用发送者昵称", () => {
      const senderAvatar = makeImage("sender-avatar");
      const common = {
        texts: [],
        images: [],
        params: togetherParams,
        config: baseConfig,
        senderAvatarImage: senderAvatar,
        senderName: "宁宁",
      };

      expect(
        applyAutoFillPolicy({ ...common, subjectName: "被戳的人" }).texts,
      ).toEqual(["一起玩被戳的人吧！"]);
      expect(applyAutoFillPolicy(common).texts).toEqual(["一起玩宁宁吧！"]);
    });

    it("没有昵称或用户自带图片时 {name} 与后端一致替换为空串", () => {
      expect(
        applyAutoFillPolicy({
          texts: [],
          images: [],
          params: togetherParams,
          config: baseConfig,
        }).texts,
      ).toEqual(["一起玩吧！"]);
      expect(
        applyAutoFillPolicy({
          texts: [],
          images: [makeImage("user-image")],
          params: togetherParams,
          config: baseConfig,
          senderName: "宁宁",
        }).texts,
      ).toEqual(["一起玩吧！"]);
    });

    it("{ta} 在缺少性别信息时替换为「它」", () => {
      const result = applyAutoFillPolicy({
        texts: [],
        images: [],
        params: makeParams({
          default_texts: ["你给我的安全感\n远不及{ta}的万分之一"],
        }),
        config: baseConfig,
        senderName: "宁宁",
      });

      expect(result.texts).toEqual(["你给我的安全感\n远不及它的万分之一"]);
    });

    it("多段模板昵称替换首段时，其余默认文案的占位符同样替换", () => {
      const result = applyAutoFillPolicy({
        texts: [],
        images: [],
        params: makeParams({
          min_texts: 2,
          max_texts: 2,
          default_texts: ["首段", "和{name}一起"],
        }),
        config: {
          ...baseConfig,
          emptyTextAutoFillRules: [
            { source: "template-default", enabled: false, weight: 100 },
            { source: "user-nickname", enabled: true, weight: 100 },
          ],
        },
        senderName: "宁宁",
      });

      expect(result.texts).toEqual(["宁宁", "和宁宁一起"]);
    });
  });
});
