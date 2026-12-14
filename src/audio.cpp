#include "audio.h"
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <functiondiscoverykeys_devpkey.h>
#include <ksmedia.h>
#include <wrl/client.h>
#include <algorithm>
#include <cmath>
#include <memory>
#include <map>

namespace luma {
using Microsoft::WRL::ComPtr;
using namespace std::chrono_literals;

namespace {
void check(HRESULT result) { if (FAILED(result)) throw result; }

ComPtr<IMMDeviceEnumerator> enumerator() {
    ComPtr<IMMDeviceEnumerator> e;
    check(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&e)));
    return e;
}

std::wstring key(IMMDevice* device) {
    LPWSTR id = nullptr;
    check(device->GetId(&id));
    std::wstring result(id);
    CoTaskMemFree(id);
    return result;
}

std::wstring friendlyName(IMMDevice* device) {
    ComPtr<IPropertyStore> props;
    PROPVARIANT value{};
    std::wstring name = L"Playback device";
    if (SUCCEEDED(device->OpenPropertyStore(STGM_READ, &props)) &&
        SUCCEEDED(props->GetValue(PKEY_Device_FriendlyName, &value)) && value.vt == VT_LPWSTR)
        name = value.pwszVal;
    PropVariantClear(&value);
    return name;
}

ComPtr<IMMDevice> resolve(IMMDeviceEnumerator* e, const std::wstring& id) {
    ComPtr<IMMDevice> device;
    if (id.empty()) check(e->GetDefaultAudioEndpoint(eRender, eConsole, &device));
    else check(e->GetDevice(id.c_str(), &device));
    return device;
}

struct Format {
    int channels, bytes, stride;
    bool floating;
    explicit Format(const WAVEFORMATEX& f) :
        channels(f.nChannels), bytes(f.wBitsPerSample / 8), stride(f.nBlockAlign) {
        bool pcm = f.wFormatTag == WAVE_FORMAT_PCM;
        floating = f.wFormatTag == WAVE_FORMAT_IEEE_FLOAT;
        if (f.wFormatTag == WAVE_FORMAT_EXTENSIBLE && f.cbSize >= 22) {
            const auto& ext = reinterpret_cast<const WAVEFORMATEXTENSIBLE&>(f);
            floating = ext.SubFormat == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT;
            pcm = ext.SubFormat == KSDATAFORMAT_SUBTYPE_PCM;
        }
        if (channels < 1 || !f.nSamplesPerSec || stride < channels * bytes ||
            (!(floating && bytes == 4) && !(pcm && bytes >= 2 && bytes <= 4)))
            throw HRESULT(AUDCLNT_E_UNSUPPORTED_FORMAT);
    }
    float decode(const BYTE* p) const {
        if (floating) {
            float f;
            memcpy(&f, p, 4);
            return std::isfinite(f) ? f : 0;
        }
        // Left-align the signed little-endian PCM value, including 24-bit PCM.
        int32_t bits = 0;
        memcpy(reinterpret_cast<BYTE*>(&bits) + (4 - bytes), p, bytes);
        return bits / 2147483648.f;
    }
    void push(Analyzer& analyzer, const BYTE* data, UINT32 frames) const {
        for (UINT32 i = 0; i < frames; ++i) {
            float pair[2]{};
            if (data) {
                for (int c = 0; c < channels; ++c)
                    pair[c % 2] += decode(data + c * bytes);
                data += stride;
            }
            analyzer.push(pair[0], channels == 1 ? pair[0] : pair[1]);
        }
    }
};
}

std::vector<Output> Audio::devices() {
    std::vector<Output> outputs;
    try {
        auto e = enumerator();
        ComPtr<IMMDeviceCollection> devices;
        check(e->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &devices));
        UINT count = 0;
        check(devices->GetCount(&count));
        for (UINT i = 0; i < count; ++i) {
            ComPtr<IMMDevice> device;
            if (SUCCEEDED(devices->Item(i, &device)))
                outputs.push_back({key(device.Get()), friendlyName(device.Get())});
        }
    } catch (HRESULT) {}
    return outputs;
}

void Audio::select(std::wstring id) {
    std::lock_guard guard(mutex);
    selected = std::move(id);
    ++revision;
    state = {};
    if (!worker.joinable())
        worker = std::jthread([this](std::stop_token stop) { run(stop); });
}

AudioState Audio::read() {
    std::lock_guard guard(mutex);
    AudioState result = state;
    // When no app is rendering, WASAPI can stop delivering packets entirely.
    float age = std::chrono::duration<float>(Clock::now() - lastData).count();
    if (age > 0.04f) {
        float decay = std::exp(-9.f * (age - 0.04f));
        auto& s = result.signal;
        s.energy *= decay;
        for (auto& level : s.levels) level *= decay;
        s.bass *= decay;
        s.mid *= decay;
        s.treble *= decay;
        s.kick *= decay;
        for (float& x : s.spectrum) x *= decay;
    }
    return result;
}

// Devices can have different clocks and sample rates. Combine the analyzed
// envelopes so a delayed copy of a song cannot cancel the original waveform.
void Audio::combine(std::stop_token stop, unsigned version) {
    struct Stream {
        Audio source;
        uint64_t lastBeat = 0;
    };
    std::map<std::wstring, Stream> streams;
    auto refresh = Clock::time_point{};
    auto lastBeat = Clock::time_point{};
    uint64_t beats = 0;
    while (!stop.stop_requested()) {
        auto now = Clock::now();
        if (now >= refresh) {
            auto outputs = devices();
            std::erase_if(streams, [&](const auto& pair) {
                return std::none_of(outputs.begin(),outputs.end(),[&](const Output& d) { return d.id == pair.first; });
            });
            for (const auto& output : outputs) {
                auto [it, added] = streams.try_emplace(output.id);
                if (added) it->second.source.select(output.id);
            }
            refresh = now + 1500ms;
        }
        AudioState mix{Status::unavailable, allOutputs.name};
        auto& s = mix.signal;
        for (auto& [id, stream] : streams) {
            auto data = stream.source.read();
            if (data.status == Status::connecting && mix.status != Status::listening)
                mix.status = Status::connecting;
            if (data.status != Status::listening) continue;
            mix.status = Status::listening;
            mix.frames += data.frames;
            auto& input = data.signal;
            s.bass = std::max(s.bass,input.bass);
            s.mid = std::max(s.mid,input.mid);
            s.treble = std::max(s.treble,input.treble);
            s.energy = std::max(s.energy,input.energy);
            for (size_t i=0; i<s.levels.size(); ++i)
                s.levels[i] = std::max(s.levels[i],input.levels[i]);
            s.kick = std::max(s.kick,input.kick);
            for (int i = 0; i < bands; ++i)
                s.spectrum[i] = std::max(s.spectrum[i],input.spectrum[i]);
            if (input.beats > stream.lastBeat && now - lastBeat > 180ms) {
                ++beats;
                lastBeat = now;
            }
            stream.lastBeat = input.beats;
        }
        s.beats = beats;
        {
            std::lock_guard guard(mutex);
            if (revision != version) return;
            state = std::move(mix);
            lastData = now;
        }
        std::this_thread::sleep_for(5ms);
    }
}

void Audio::run(std::stop_token stop) {
    HRESULT initialized = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    unsigned version = 0;
    auto changed = [&] { std::lock_guard guard(mutex); return revision != version; };
    while (!stop.stop_requested()) {
        std::wstring requested;
        {
            std::lock_guard guard(mutex);
            requested = selected;
            version = revision;
        }
        try {
            check(initialized);
            if (requested == allOutputs.id) {
                combine(stop, version);
                continue;
            }
            auto e = enumerator();
            auto device = resolve(e.Get(), requested);
            auto id = key(device.Get());
            auto name = friendlyName(device.Get());
            ComPtr<IAudioClient> client;
            check(device->Activate(__uuidof(IAudioClient), CLSCTX_INPROC_SERVER, nullptr, &client));
            WAVEFORMATEX* format = nullptr;
            check(client->GetMixFormat(&format));
            std::unique_ptr<WAVEFORMATEX, decltype(&CoTaskMemFree)> owned(format, CoTaskMemFree);
            Format decoder(*format);
            check(client->Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK,
                                     1000000, 0, format, nullptr));
            ComPtr<IAudioCaptureClient> capture;
            check(client->GetService(IID_PPV_ARGS(&capture)));
            auto analyzer = std::make_unique<Analyzer>(format->nSamplesPerSec);
            check(client->Start());
            {
                std::lock_guard guard(mutex);
                if (revision == version) state = {Status::listening, name};
            }
            auto verifyAt = Clock::now() + 750ms;
            auto last = Clock::now();
            uint64_t beatOffset = 0;
            while (!stop.stop_requested() && !changed()) {
                if (Clock::now() >= verifyAt) {
                    if (requested.empty() && key(resolve(e.Get(), {}).Get()) != id) break;
                    DWORD status;
                    check(device->GetState(&status));
                    if (!(status & DEVICE_STATE_ACTIVE)) break;
                    verifyAt = Clock::now() + 750ms;
                }
                UINT32 next = 0;
                check(capture->GetNextPacketSize(&next));
                if (!next) {
                    std::this_thread::sleep_for(4ms);
                    continue;
                }
                if (Clock::now() - last > 180ms) {
                    beatOffset += analyzer->signal().beats;
                    analyzer = std::make_unique<Analyzer>(format->nSamplesPerSec);
                }
                BYTE* data = nullptr;
                UINT32 frames;
                DWORD flags;
                check(capture->GetBuffer(&data, &frames, &flags, nullptr, nullptr));
                decoder.push(*analyzer, flags & AUDCLNT_BUFFERFLAGS_SILENT ? nullptr : data, frames);
                check(capture->ReleaseBuffer(frames));
                last = Clock::now();
                std::lock_guard guard(mutex);
                if (version == revision) {
                    state.signal = analyzer->signal();
                    state.signal.beats += beatOffset;
                    state.frames += frames;
                    lastData = last;
                }
            }
            client->Stop();
        } catch (HRESULT error) {
            {
                std::lock_guard guard(mutex);
                if (revision == version) state = {Status::unavailable, {}, {}, 0, error};
            }
            for (int n = 0; n < 20 && !stop.stop_requested() && !changed(); ++n)
                std::this_thread::sleep_for(50ms);
        }
    }
    if (SUCCEEDED(initialized)) CoUninitialize();
}
}
