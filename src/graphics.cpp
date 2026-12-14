#include "graphics.h"
#include <wincodec.h>
#include "fieldVS.h"
#include "dustVS.h"
#include "screenVS.h"
#include "fieldPS.h"
#include "dustPS.h"
#include "artPS.h"
#include "downPS.h"
#include "upPS.h"
#include "finalPS.h"

namespace luma {
namespace {
struct Frame {
    float width, height, t, weight;
    float bass, mid, high, energy;
    float kick, glow, beatAge, gain;
    UINT scene, palette, steps, rows;
    Color colors[5];
    std::array<float, bands> spectrum;
    float psychedelia, oldMirror, newMirror, blend;
    float intensity, burst, dropAge, padding;
};
static_assert(sizeof(Frame) == 432);
}

Graphics::Graphics(HWND window) {
    D3D_FEATURE_LEVEL level = D3D_FEATURE_LEVEL_11_0;
    auto init = [&](D3D_DRIVER_TYPE driver) {
        return D3D11CreateDevice(nullptr, driver, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                                 &level, 1, D3D11_SDK_VERSION, &device, nullptr, &ctx);
    };
    if (FAILED(init(D3D_DRIVER_TYPE_HARDWARE))) checkHR(init(D3D_DRIVER_TYPE_WARP));
    if (window) {
        ComPtr<IDXGIDevice1> dxgi;
        ComPtr<IDXGIAdapter> adapter;
        ComPtr<IDXGIFactory2> factory;
        checkHR(device.As(&dxgi));
        checkHR(dxgi->GetAdapter(&adapter));
        checkHR(adapter->GetParent(IID_PPV_ARGS(&factory)));
        checkHR(dxgi->SetMaximumFrameLatency(1));
        DXGI_SWAP_CHAIN_DESC1 desc{};
        desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
        desc.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
        desc.SampleDesc.Count = 1;
        desc.BufferCount = 2;
        desc.SwapEffect = DXGI_SWAP_EFFECT_FLIP_DISCARD;
        checkHR(factory->CreateSwapChainForHwnd(device.Get(), window, &desc, nullptr, nullptr, &chain));
        factory->MakeWindowAssociation(window, DXGI_MWA_NO_ALT_ENTER);
    }
    checkHR(D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, drawing.GetAddressOf()));
    checkHR(device->CreateVertexShader(fieldVS, sizeof fieldVS, nullptr, &field));
    checkHR(device->CreateVertexShader(dustVS, sizeof dustVS, nullptr, &dust));
    checkHR(device->CreateVertexShader(screenVS, sizeof screenVS, nullptr, &quad));
    checkHR(device->CreatePixelShader(fieldPS, sizeof fieldPS, nullptr, &line));
    checkHR(device->CreatePixelShader(dustPS, sizeof dustPS, nullptr, &point));
    checkHR(device->CreatePixelShader(artPS, sizeof artPS, nullptr, &art));
    checkHR(device->CreatePixelShader(downPS, sizeof downPS, nullptr, &down));
    checkHR(device->CreatePixelShader(upPS, sizeof upPS, nullptr, &up));
    checkHR(device->CreatePixelShader(finalPS, sizeof finalPS, nullptr, &finish));
    D3D11_BUFFER_DESC cb{};
    cb.ByteWidth = sizeof(Frame);
    cb.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
    checkHR(device->CreateBuffer(&cb, nullptr, &constants));
    D3D11_SAMPLER_DESC sd{};
    sd.Filter = D3D11_FILTER_MIN_MAG_MIP_LINEAR;
    sd.AddressU = sd.AddressV = sd.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    checkHR(device->CreateSamplerState(&sd, &sampler));
    D3D11_BLEND_DESC bd{};
    auto& blend = bd.RenderTarget[0];
    blend.BlendEnable = true;
    blend.SrcBlend = blend.DestBlend = blend.SrcBlendAlpha = blend.DestBlendAlpha = D3D11_BLEND_ONE;
    blend.BlendOp = blend.BlendOpAlpha = D3D11_BLEND_OP_ADD;
    blend.RenderTargetWriteMask = D3D11_COLOR_WRITE_ENABLE_ALL;
    checkHR(device->CreateBlendState(&bd, &additive));
    D3D11_RASTERIZER_DESC rd{};
    rd.FillMode = D3D11_FILL_SOLID;
    rd.CullMode = D3D11_CULL_NONE;
    rd.DepthClipEnable = TRUE;
    checkHR(device->CreateRasterizerState(&rd, &raster));
}

void Graphics::create(Surface& s, UINT w, UINT h, bool output) {
    s = {};
    s.w = w;
    s.h = h;
    if (output && chain) {
        checkHR(chain->GetBuffer(0, IID_PPV_ARGS(&s.texture)));
    } else {
        D3D11_TEXTURE2D_DESC td{};
        td.Width = w;
        td.Height = h;
        td.Format = output ? DXGI_FORMAT_B8G8R8A8_UNORM : DXGI_FORMAT_R16G16B16A16_FLOAT;
        td.MipLevels = td.ArraySize = td.SampleDesc.Count = 1;
        td.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
        checkHR(device->CreateTexture2D(&td, nullptr, &s.texture));
    }
    checkHR(device->CreateRenderTargetView(s.texture.Get(), nullptr, &s.rtv));
    if (!output) checkHR(device->CreateShaderResourceView(s.texture.Get(), nullptr, &s.srv));
}

void Graphics::resize(UINT w, UINT h) {
    if (!w || !h || (w == target.w && h == target.h)) return;
    ctx->ClearState();
    canvas.Reset();
    target = {};
    if (chain) checkHR(chain->ResizeBuffers(0, w, h, DXGI_FORMAT_UNKNOWN, 0));
    create(target, w, h, true);
    create(lights, w, h);
    for (auto& s : bloom) {
        w = std::max(1u, w / 2);
        h = std::max(1u, h / 2);
        create(s, w, h);
    }
    ComPtr<IDXGISurface> surface;
    checkHR(target.texture.As(&surface));
    auto props = D2D1::RenderTargetProperties(D2D1_RENDER_TARGET_TYPE_DEFAULT,
        D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_IGNORE), 96, 96);
    checkHR(drawing->CreateDxgiSurfaceRenderTarget(surface.Get(), props, &canvas));
}

void Graphics::bind(Surface& s, bool add) {
    ctx->OMSetRenderTargets(1, s.rtv.GetAddressOf(), nullptr);
    ctx->OMSetBlendState(add ? additive.Get() : nullptr, nullptr, 0xffffffff);
    D3D11_VIEWPORT vp{0, 0, float(s.w), float(s.h), 0, 1};
    ctx->RSSetViewports(1, &vp);
}

void Graphics::pass(Surface& dest, Surface& src, PS& shader, bool add, Surface* haze) {
    bind(dest, add);
    ctx->PSSetShader(shader.Get(), nullptr, 0);
    ID3D11ShaderResourceView* views[2]{src.srv.Get(), haze ? haze->srv.Get() : nullptr};
    ctx->PSSetShaderResources(0, 2, views);
    ctx->Draw(3, 0);
    ID3D11ShaderResourceView* empty[2]{};
    ctx->PSSetShaderResources(0, 2, empty);
}

void Graphics::render(const Show& show) {
    const auto& s = show.signal;
    const auto& d = show.dynamics;
    float g = show.sensitivity*d.drive();
    Frame cb{};
    cb.intensity = d.intensity;
    cb.burst = d.burst*show.sensitivity;
    cb.dropAge = d.dropAge;
    cb.width = float(target.w);
    cb.height = float(target.h);
    cb.t = float(show.time);
    cb.bass = s.bass * g;
    cb.mid = s.mid * g;
    cb.high = s.treble * g;
    cb.energy = s.energy * g;
    cb.kick = s.kick * g;
    cb.glow = show.glow*(.24f+.98f*d.intensity+.6f*cb.burst);
    cb.beatAge = show.beatAge;
    cb.gain = g;
    cb.palette = show.palette;
    std::copy(show.colors.begin(),show.colors.end(),cb.colors);
    cb.spectrum = s.spectrum;
    cb.psychedelia = show.psychedelia*std::min(1.35f,.16f+1.18f*d.intensity+.44f*cb.burst);
    cb.oldMirror = float(show.mirror.from);
    cb.newMirror = float(show.mirror.current);
    cb.blend = show.mirror.blend;
    ctx->VSSetConstantBuffers(0, 1, constants.GetAddressOf());
    ctx->PSSetConstantBuffers(0, 1, constants.GetAddressOf());
    ctx->RSSetState(raster.Get());
    ctx->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP);
    bind(lights, true);
    const float black[4]{};
    ctx->ClearRenderTargetView(lights.rtv.Get(), black);
    // Composite live scenes in linear light, then apply bloom and mirrors once.
    constexpr UINT rows[] = {192, 192, 2200, 128};
    for (UINT i = 0; i < sceneCount; ++i) {
        if (show.weights[i] <= 0) continue;
        cb.weight = show.weights[i];
        cb.scene = i;
        cb.steps = i == 2 ? 36 : 640;
        cb.rows = i < 4 ? rows[i] : 0;
        ctx->UpdateSubresource(constants.Get(), 0, nullptr, &cb, 0, 0);
        if (i >= 4) {
            ctx->VSSetShader(quad.Get(), nullptr, 0);
            ctx->PSSetShader(art.Get(), nullptr, 0);
            ctx->Draw(3,0);
            continue;
        }
        ctx->VSSetShader(field.Get(), nullptr, 0);
        ctx->PSSetShader(line.Get(), nullptr, 0);
        ctx->DrawInstanced(2 * (cb.steps + 1), cb.rows, 0, 0);
        ctx->VSSetShader(dust.Get(), nullptr, 0);
        ctx->PSSetShader(point.Get(), nullptr, 0);
        ctx->DrawInstanced(4, 64000, 0, 0);
    }

    // Each level spreads light further. Add all scales back together before
    // tone mapping so the fine details survive inside the broad glow.
    ctx->PSSetSamplers(0, 1, sampler.GetAddressOf());
    ctx->VSSetShader(quad.Get(), nullptr, 0);
    pass(bloom[0], lights, down, false);
    for (size_t i = 1; i < bloom.size(); ++i) pass(bloom[i], bloom[i - 1], down, false);
    for (size_t i = bloom.size() - 1; i > 0; --i) pass(bloom[i - 1], bloom[i], up, true);
    pass(target, lights, finish, false, &bloom[0]);
    ctx->OMSetRenderTargets(0, nullptr, nullptr);
}

void Graphics::readPixels(const std::function<void(BYTE*, UINT, UINT, UINT)>& consume) {
    D3D11_TEXTURE2D_DESC desc;
    target.texture->GetDesc(&desc);
    desc.BindFlags = 0;
    desc.Usage = D3D11_USAGE_STAGING;
    desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    ComPtr<ID3D11Texture2D> staging;
    checkHR(device->CreateTexture2D(&desc, nullptr, &staging));
    ctx->CopyResource(staging.Get(), target.texture.Get());
    D3D11_MAPPED_SUBRESOURCE pixels{};
    checkHR(ctx->Map(staging.Get(), 0, D3D11_MAP_READ, 0, &pixels));
    consume(static_cast<BYTE*>(pixels.pData), pixels.RowPitch, target.w, target.h);
    ctx->Unmap(staging.Get(), 0);
}

void Graphics::save(const wchar_t* file) {
    ComPtr<IWICImagingFactory> wic;
    ComPtr<IWICStream> stream;
    ComPtr<IWICBitmapEncoder> encoder;
    ComPtr<IWICBitmapFrameEncode> frame;
    checkHR(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&wic)));
    checkHR(wic->CreateStream(&stream));
    checkHR(stream->InitializeFromFilename(file, GENERIC_WRITE));
    checkHR(wic->CreateEncoder(GUID_ContainerFormatPng, nullptr, &encoder));
    checkHR(encoder->Initialize(stream.Get(), WICBitmapEncoderNoCache));
    checkHR(encoder->CreateNewFrame(&frame, nullptr));
    checkHR(frame->Initialize(nullptr));
    checkHR(frame->SetSize(target.w, target.h));
    auto format = GUID_WICPixelFormat32bppBGRA;
    checkHR(frame->SetPixelFormat(&format));
    HRESULT hr = E_FAIL;
    readPixels([&](BYTE* data, UINT pitch, UINT, UINT h) {
        hr = frame->WritePixels(h, pitch, pitch * h, data);
    });
    checkHR(hr);
    checkHR(frame->Commit());
    checkHR(encoder->Commit());
}
}
