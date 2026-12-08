import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { useState, useCallback, useMemo, useRef } from "react";
import { LuEye, LuEyeOff } from "react-icons/lu";
import useSWR, { useSWRConfig } from "swr";
import { FrigateConfig } from "@/types/frigateConfig";
import {
  WizardFormData,
  CameraBrand,
  CameraSourceType,
  LocalVideoListResponse,
  LocalVideoProbeResponse,
  CAMERA_BRANDS,
  CAMERA_BRAND_VALUES,
} from "@/types/cameraWizard";
import { fetchLocalVideos, probeLocalVideo } from "@/api/localVideos";
import PhoneCameraPanel from "@/components/settings/phone/PhoneCameraPanel";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { LuInfo } from "react-icons/lu";

type Step1NameCameraProps = {
  wizardData: Partial<WizardFormData>;
  onUpdate: (data: Partial<WizardFormData>) => void;
  onNext: (data?: Partial<WizardFormData>) => void;
  onCancel: () => void;
  canProceed?: boolean;
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Step1NameCamera({
  wizardData,
  onUpdate,
  onNext,
  onCancel,
}: Step1NameCameraProps) {
  const { t } = useTranslation(["views/settings"]);
  const { data: config } = useSWR<FrigateConfig>("config");
  const { mutate } = useSWRConfig();
  const [showPassword, setShowPassword] = useState(false);
  const [probeMode, setProbeMode] = useState<boolean>(
    wizardData.probeMode ?? true,
  );
  const [sourceType, setSourceType] = useState<CameraSourceType>(
    wizardData.sourceType ?? "network",
  );
  const [localVideoPath, setLocalVideoPath] = useState(
    wizardData.localVideoPath ?? "",
  );
  const [localVideoName, setLocalVideoName] = useState(
    wizardData.localVideoName ?? "",
  );
  const [localVideoMetadata, setLocalVideoMetadata] = useState<
    LocalVideoProbeResponse | undefined
  >(wizardData.localVideoMetadata);
  const [localVideoProbeError, setLocalVideoProbeError] = useState<
    string | null
  >(null);
  const [isProbingLocalVideo, setIsProbingLocalVideo] = useState(false);
  const localProbeRequest = useRef(0);
  const {
    data: localVideos,
    isLoading: localVideosLoading,
    error: localVideosError,
  } = useSWR<LocalVideoListResponse>(
    sourceType === "local_video" ? "local_videos" : null,
    fetchLocalVideos,
  );

  const existingCameraNames = useMemo(() => {
    if (!config?.cameras) {
      return [];
    }
    return Object.keys(config.cameras);
  }, [config]);

  const step1FormData = z
    .object({
      cameraName: z
        .string()
        .min(1, t("cameraWizard.step1.errors.nameRequired"))
        .max(64, t("cameraWizard.step1.errors.nameLength"))
        .refine(
          (value) => !existingCameraNames.includes(value),
          t("cameraWizard.step1.errors.nameExists"),
        ),
      host: z.string().optional(),
      username: z.string().optional(),
      password: z.string().optional(),
      brandTemplate: z.enum(CAMERA_BRAND_VALUES).optional(),
      onvifPort: z.coerce
        .number<number>({
          message: t("cameraWizard.step1.errors.onvifPortInvalid"),
        })
        .int(t("cameraWizard.step1.errors.onvifPortInvalid"))
        .min(1, t("cameraWizard.step1.errors.onvifPortInvalid"))
        .max(65535, t("cameraWizard.step1.errors.onvifPortInvalid"))
        .optional(),
      useDigestAuth: z.boolean().optional(),
      customUrl: z
        .string()
        .optional()
        .refine(
          (val) =>
            !val || val.startsWith("rtsp://") || val.startsWith("rtsps://"),
          t("cameraWizard.step1.errors.customUrlRtspRequired"),
        ),
    })
    .refine(
      (data) => {
        // If brand is "other", customUrl is required
        if (data.brandTemplate === "other") {
          return data.customUrl && data.customUrl.trim().length > 0;
        }
        // If brand is not "other", host is required
        return data.host && data.host.trim().length > 0;
      },
      {
        message: t("cameraWizard.step1.errors.brandOrCustomUrlRequired"),
        path: ["customUrl"],
      },
    );

  const form = useForm<z.infer<typeof step1FormData>>({
    resolver: zodResolver(step1FormData),
    defaultValues: {
      cameraName: wizardData.cameraName || "",
      host: wizardData.host || "",
      username: wizardData.username || "",
      password: wizardData.password || "",
      brandTemplate:
        wizardData.brandTemplate &&
        CAMERA_BRAND_VALUES.includes(wizardData.brandTemplate as CameraBrand)
          ? (wizardData.brandTemplate as CameraBrand)
          : "dahua",
      customUrl: wizardData.customUrl || "",
      onvifPort: wizardData.onvifPort ?? 80,
      useDigestAuth: wizardData.useDigestAuth ?? false,
    },
    mode: "onChange",
  });

  const watchedBrand = form.watch("brandTemplate");
  const watchedHost = form.watch("host");
  const watchedCustomUrl = form.watch("customUrl");

  const hostPresent = !!(watchedHost && watchedHost.trim());
  const customPresent = !!(watchedCustomUrl && watchedCustomUrl.trim());
  const cameraNamePresent = !!(form.getValues().cameraName || "").trim();

  const isContinueButtonEnabled =
    sourceType === "local_video"
      ? cameraNamePresent &&
        !!localVideoPath &&
        !!localVideoMetadata &&
        !isProbingLocalVideo
      : sourceType === "phone"
        ? cameraNamePresent
        : cameraNamePresent &&
          (probeMode
            ? hostPresent
            : watchedBrand === "other"
              ? customPresent
              : hostPresent);

  const onSubmit = (data: z.infer<typeof step1FormData>) => {
    onUpdate({ ...data, probeMode, sourceType });
  };

  const handleSourceChange = useCallback(
    (value: string) => {
      const nextSource = value as CameraSourceType;
      setSourceType(nextSource);
      onUpdate({ sourceType: nextSource });
    },
    [onUpdate],
  );

  const handlePhoneChanged = useCallback(() => {
    mutate("config");
  }, [mutate]);

  const handleSelectLocalVideo = useCallback(
    async (file: LocalVideoListResponse["videos"][number]) => {
      const requestId = localProbeRequest.current + 1;
      localProbeRequest.current = requestId;
      setLocalVideoPath(file.path);
      setLocalVideoName(file.name);
      setLocalVideoMetadata(undefined);
      setLocalVideoProbeError(null);
      setIsProbingLocalVideo(true);

      try {
        const metadata = await probeLocalVideo(file.path);
        if (localProbeRequest.current !== requestId) {
          return;
        }
        if (!metadata.success || !metadata.video) {
          throw new Error("probe failed");
        }
        setLocalVideoMetadata(metadata);
        onUpdate({
          sourceType: "local_video",
          localVideoPath: file.path,
          localVideoName: file.name,
          localVideoMetadata: metadata,
        });
      } catch {
        if (localProbeRequest.current !== requestId) {
          return;
        }
        setLocalVideoMetadata(undefined);
        setLocalVideoProbeError(t("cameraWizard.step1.localVideoProbeError"));
      } finally {
        if (localProbeRequest.current === requestId) {
          setIsProbingLocalVideo(false);
        }
      }
    },
    [onUpdate, t],
  );

  const handleContinue = useCallback(async () => {
    if (sourceType === "local_video") {
      const isValid = await form.trigger("cameraName");
      if (!isValid || !localVideoPath || !localVideoMetadata) {
        return;
      }

      onNext({
        ...form.getValues(),
        probeMode,
        sourceType,
        localVideoPath,
        localVideoName,
        localVideoMetadata,
      });
      return;
    }

    if (sourceType === "phone") {
      const isValid = await form.trigger("cameraName");
      if (!isValid) {
        return;
      }

      onNext({ ...form.getValues(), probeMode, sourceType });
      return;
    }

    const isValid = await form.trigger();
    if (isValid) {
      const data = form.getValues();
      onNext({ ...data, probeMode, sourceType });
    }
  }, [
    form,
    localVideoMetadata,
    localVideoName,
    localVideoPath,
    onNext,
    probeMode,
    sourceType,
  ]);

  return (
    <div className="space-y-6">
      <div className="text-sm text-muted-foreground">
        {t("cameraWizard.step1.description")}
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <FormField
            control={form.control}
            name="cameraName"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-primary-variant">
                  {t("cameraWizard.step1.cameraName")}
                </FormLabel>
                <FormControl>
                  <Input
                    className="h-8"
                    placeholder={t("cameraWizard.step1.cameraNamePlaceholder")}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="space-y-3">
            <FormLabel className="text-primary-variant">
              {t("cameraWizard.step1.sourceType")}
            </FormLabel>
            <RadioGroup
              value={sourceType}
              onValueChange={handleSourceChange}
              data-testid="camera-source-type"
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem
                  value="network"
                  id="source-network"
                  className={
                    sourceType === "network"
                      ? "bg-selected from-selected/50 to-selected/90 text-selected"
                      : "bg-secondary from-secondary/50 to-secondary/90 text-secondary"
                  }
                />
                <label
                  htmlFor="source-network"
                  className="cursor-pointer text-sm"
                >
                  {t("cameraWizard.step1.sourceNetwork")}
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem
                  value="local_video"
                  id="source-local-video"
                  className={
                    sourceType === "local_video"
                      ? "bg-selected from-selected/50 to-selected/90 text-selected"
                      : "bg-secondary from-secondary/50 to-secondary/90 text-secondary"
                  }
                />
                <label
                  htmlFor="source-local-video"
                  className="cursor-pointer text-sm"
                >
                  {t("cameraWizard.step1.sourceLocalVideo")}
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem
                  value="phone"
                  id="source-phone"
                  className={
                    sourceType === "phone"
                      ? "bg-selected from-selected/50 to-selected/90 text-selected"
                      : "bg-secondary from-secondary/50 to-secondary/90 text-secondary"
                  }
                />
                <label
                  htmlFor="source-phone"
                  className="cursor-pointer text-sm"
                >
                  {t("cameraWizard.step1.sourcePhone")}
                </label>
              </div>
            </RadioGroup>
            <FormDescription>
              {t("cameraWizard.step1.sourceDescription")}
            </FormDescription>
          </div>

          {sourceType === "local_video" && (
            <div className="space-y-3" data-testid="local-video-picker">
              <FormDescription>
                {t("cameraWizard.step1.localVideoDescription")}
              </FormDescription>

              <div
                className="flex items-start gap-2 rounded-md border border-selected/40 bg-selected/10 p-3 text-sm"
                data-testid="local-video-loop-notice"
              >
                <LuInfo className="mt-0.5 size-4 shrink-0 text-selected" />
                <span>{t("cameraWizard.step1.localVideoLoopNotice")}</span>
              </div>

              {localVideosLoading && (
                <div className="text-sm text-muted-foreground">
                  {t("cameraWizard.step1.localVideoLoading")}
                </div>
              )}

              {!localVideosLoading && localVideosError && (
                <div className="text-sm text-danger" role="alert">
                  {t("cameraWizard.step1.localVideoLoadError")}
                </div>
              )}

              {!localVideosLoading && localVideos?.videos.length === 0 && (
                <div
                  className="rounded-md border border-dashed p-4 text-sm text-muted-foreground"
                  data-testid="local-video-empty"
                >
                  {t("cameraWizard.step1.localVideoEmpty", {
                    mediaRoot: localVideos.media_root,
                  })}
                </div>
              )}

              {!localVideosLoading && (localVideos?.videos.length ?? 0) > 0 && (
                <div
                  className="max-h-56 overflow-y-auto rounded-md border"
                  data-testid="local-video-list"
                >
                  {localVideos?.videos.map((video) => (
                    <button
                      key={video.path}
                      type="button"
                      className={`flex w-full items-center justify-between gap-4 border-b px-3 py-2 text-left text-sm last:border-b-0 ${
                        localVideoPath === video.path
                          ? "bg-selected/15 text-selected"
                          : "hover:bg-secondary/40"
                      }`}
                      onClick={() => handleSelectLocalVideo(video)}
                      data-testid={`local-video-file-${video.name}`}
                    >
                      <span className="min-w-0 truncate">{video.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatFileSize(video.size)} ·{" "}
                        {new Date(video.modified_at).toLocaleString()}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {isProbingLocalVideo && (
                <div className="text-sm text-muted-foreground">
                  {t("cameraWizard.step1.localVideoProbing")}
                </div>
              )}

              {localVideoProbeError && (
                <div className="text-sm text-danger" role="alert">
                  {localVideoProbeError}
                </div>
              )}

              {localVideoMetadata?.video && (
                <div
                  className="space-y-1 rounded-md border border-selected/40 bg-selected/10 p-3 text-sm"
                  data-testid="local-video-probe-result"
                >
                  <div className="font-medium">{localVideoName}</div>
                  <div>
                    {t("cameraWizard.step1.localVideoResolution", {
                      width: localVideoMetadata.video.width,
                      height: localVideoMetadata.video.height,
                    })}
                    {localVideoMetadata.video.fps
                      ? ` · ${t("cameraWizard.step1.localVideoFps", {
                          fps: Number(localVideoMetadata.video.fps.toFixed(2)),
                        })}`
                      : ""}
                  </div>
                  <div className="text-muted-foreground">
                    {localVideoMetadata.video.codec
                      ? t("cameraWizard.step1.localVideoCodec", {
                          codec: localVideoMetadata.video.codec,
                        })
                      : ""}
                    {localVideoMetadata.video.duration
                      ? ` · ${t("cameraWizard.step1.localVideoDuration", {
                          duration: Math.round(
                            localVideoMetadata.video.duration,
                          ),
                        })}`
                      : ""}
                  </div>
                </div>
              )}
            </div>
          )}

          {sourceType === "phone" && (
            <div className="space-y-3" data-testid="phone-camera-picker">
              <FormDescription>
                {t("cameraWizard.step1.phoneDescription")}
              </FormDescription>
              <PhoneCameraPanel
                showCreate={false}
                onChanged={handlePhoneChanged}
              />
            </div>
          )}

          {sourceType === "network" && (
            <>
              <div className="space-y-4">
                <FormField
                  control={form.control}
                  name="host"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-primary-variant">
                        {t("cameraWizard.step1.host")}
                      </FormLabel>
                      <FormControl>
                        <Input
                          className="h-8"
                          placeholder="192.168.1.100"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="username"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-primary-variant">
                        {t("cameraWizard.step1.username")}
                      </FormLabel>
                      <FormControl>
                        <Input
                          className="h-8"
                          placeholder={t(
                            "cameraWizard.step1.usernamePlaceholder",
                          )}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-primary-variant">
                        {t("cameraWizard.step1.password")}
                      </FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            className="h-8 pr-10"
                            type={showPassword ? "text" : "password"}
                            placeholder={t(
                              "cameraWizard.step1.passwordPlaceholder",
                            )}
                            {...field}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                            onClick={() => setShowPassword(!showPassword)}
                          >
                            {showPassword ? (
                              <LuEyeOff className="size-4" />
                            ) : (
                              <LuEye className="size-4" />
                            )}
                          </Button>
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="space-y-3 pt-4">
                <FormLabel className="text-primary-variant">
                  {t("cameraWizard.step1.detectionMethod")}
                </FormLabel>
                <RadioGroup
                  value={probeMode ? "probe" : "manual"}
                  onValueChange={(value) => {
                    setProbeMode(value === "probe");
                  }}
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem
                      value="probe"
                      id="probe-mode"
                      className={
                        probeMode
                          ? "bg-selected from-selected/50 to-selected/90 text-selected"
                          : "bg-secondary from-secondary/50 to-secondary/90 text-secondary"
                      }
                    />
                    <label
                      htmlFor="probe-mode"
                      className="cursor-pointer text-sm"
                    >
                      {t("cameraWizard.step1.probeMode")}
                    </label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem
                      value="manual"
                      id="manual-mode"
                      className={
                        !probeMode
                          ? "bg-selected from-selected/50 to-selected/90 text-selected"
                          : "bg-secondary from-secondary/50 to-secondary/90 text-secondary"
                      }
                    />
                    <label
                      htmlFor="manual-mode"
                      className="cursor-pointer text-sm"
                    >
                      {t("cameraWizard.step1.manualMode")}
                    </label>
                  </div>
                </RadioGroup>
                <FormDescription>
                  {t("cameraWizard.step1.detectionMethodDescription")}
                </FormDescription>
              </div>

              {probeMode && (
                <FormField
                  control={form.control}
                  name="onvifPort"
                  render={({ field, fieldState }) => (
                    <FormItem>
                      <FormLabel className="text-primary-variant">
                        {t("cameraWizard.step1.onvifPort")}
                      </FormLabel>
                      <FormControl>
                        <Input
                          className="h-8"
                          type="text"
                          {...field}
                          placeholder="80"
                        />
                      </FormControl>
                      <FormDescription>
                        {t("cameraWizard.step1.onvifPortDescription")}
                      </FormDescription>
                      <FormMessage>
                        {fieldState.error ? fieldState.error.message : null}
                      </FormMessage>
                    </FormItem>
                  )}
                />
              )}

              {probeMode && (
                <FormField
                  control={form.control}
                  name="useDigestAuth"
                  render={({ field }) => (
                    <FormItem className="flex items-start space-x-2">
                      <FormControl>
                        <Checkbox
                          className="size-5 text-white accent-white data-[state=checked]:bg-selected data-[state=checked]:text-white"
                          checked={!!field.value}
                          onCheckedChange={(val) => field.onChange(!!val)}
                        />
                      </FormControl>
                      <div className="flex flex-1 flex-col space-y-1">
                        <FormLabel className="mb-0 text-primary-variant">
                          {t("cameraWizard.step1.useDigestAuth")}
                        </FormLabel>
                        <FormDescription className="mt-0">
                          {t("cameraWizard.step1.useDigestAuthDescription")}
                        </FormDescription>
                      </div>
                    </FormItem>
                  )}
                />
              )}

              {!probeMode && (
                <div className="space-y-4">
                  <FormField
                    control={form.control}
                    name="brandTemplate"
                    render={({ field }) => (
                      <FormItem>
                        <div className="flex items-center gap-1 pb-1">
                          <FormLabel className="text-primary-variant">
                            {t("cameraWizard.step1.cameraBrand")}
                          </FormLabel>
                          {field.value &&
                            (() => {
                              const selectedBrand = CAMERA_BRANDS.find(
                                (brand) => brand.value === field.value,
                              );
                              return selectedBrand &&
                                selectedBrand.value != "other" ? (
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-4 w-4 p-0"
                                    >
                                      <LuInfo className="size-3" />
                                    </Button>
                                  </PopoverTrigger>
                                  <PopoverContent className="pointer-events-auto w-80 text-primary-variant">
                                    <div className="space-y-2">
                                      <h4 className="font-medium">
                                        {selectedBrand.label}
                                      </h4>
                                      <p className="break-all text-sm text-muted-foreground">
                                        {t(
                                          "cameraWizard.step1.brandUrlFormat",
                                          {
                                            exampleUrl:
                                              selectedBrand.exampleUrl,
                                          },
                                        )}
                                      </p>
                                    </div>
                                  </PopoverContent>
                                </Popover>
                              ) : null;
                            })()}
                        </div>
                        <Select
                          onValueChange={field.onChange}
                          defaultValue={field.value}
                        >
                          <FormControl>
                            <SelectTrigger className="h-8">
                              <SelectValue
                                placeholder={t(
                                  "cameraWizard.step1.selectBrand",
                                )}
                              />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {CAMERA_BRANDS.map((brand) => (
                              <SelectItem key={brand.value} value={brand.value}>
                                {brand.label.toLowerCase() === "other"
                                  ? t("label.other", { ns: "common" })
                                  : brand.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {watchedBrand == "other" && (
                    <FormField
                      control={form.control}
                      name="customUrl"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-primary-variant">
                            {t("cameraWizard.step1.customUrl")}
                          </FormLabel>
                          <FormControl>
                            <Input
                              className="h-8"
                              placeholder="rtsp://username:password@host:port/path"
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </form>
      </Form>

      <div className="flex flex-col-reverse gap-2 pt-3 sm:flex-row sm:justify-end">
        <Button type="button" onClick={onCancel} className="sm:flex-1">
          {t("button.cancel", { ns: "common" })}
        </Button>
        <Button
          type="button"
          onClick={handleContinue}
          disabled={!isContinueButtonEnabled}
          variant="select"
          className="flex items-center justify-center gap-2 sm:flex-1"
        >
          {t("button.continue", { ns: "common" })}
        </Button>
      </div>
    </div>
  );
}
