#include "graphics.h"
#include <wincodec.h>
#include <span>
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
    float intensity, burst, dropAge, dancers;
    float danceOpacity, danceBlur, tileScale, ripple;
    Color danceLight;
};
// Each pair of characters represents a 12-bit quarter-pixel coordinate.
// The last two characters per vertex store signed rig offsets around 32.
// The same compact paths are loaded by Canvas in dance.js.
#define danceFrame(path) path,
#define stageFrame(path)
constexpr const char* studio[] = {
#include "../web/pose.js"
};
#undef danceFrame
#undef stageFrame
#define danceFrame(path)
#define stageFrame(path) path,
constexpr const char* stage[] = {
#include "../web/pose.js"
};
#undef danceFrame
#undef stageFrame

#define windowFrame(path) path,
constexpr const char* windowDance[] = {
#include "../web/window.js"
};
#undef windowFrame
using Clip = std::span<const char* const>;

int digit(char c) {
    if (c >= 'a') return c-'a'+26;
    if (c >= 'A') return c-'A';
    if (c >= '0') return c-'0'+52;
    return c=='+' ? 62 : 63;
}

float coordinate(const char* data) {
    return (64*digit(data[0])+digit(data[1]))*.25f;
}

void silhouette(ID2D1Factory* factory, ID2D1RenderTarget* target, ID2D1Brush* brush,
                Clip clip, double beat, float motion) {
    double phase = beat/16 - std::floor(beat/16);
    const char* path = clip[size_t(phase*clip.size()) % clip.size()];
    ComPtr<ID2D1PathGeometry> shape;
    ComPtr<ID2D1GeometrySink> sink;
    checkHR(factory->CreatePathGeometry(&shape));
    checkHR(shape->Open(&sink));
    sink->SetFillMode(D2D1_FILL_MODE_ALTERNATE);
    auto point = [](const char* p,float amount) {
        return D2D1::Point2F(coordinate(p)+amount*(digit(p[4])-32),
                            coordinate(p+2)+amount*(digit(p[5])-32));
    };
    while (*path) {
        sink->BeginFigure(point(path,motion),D2D1_FIGURE_BEGIN_FILLED);
        path += 6;
        while (*path && *path!='.') {
            sink->AddLine(point(path,motion));
            path += 6;
        }
        sink->EndFigure(D2D1_FIGURE_END_CLOSED);
        if (*path) ++path;
    }
    checkHR(sink->Close());
    target->FillGeometry(shape.Get(),brush);
}
#include "unison.h"
static_assert(sizeof(Frame) == 464);
}

void drawCreditDancer(ID2D1RenderTarget* target, ID2D1Brush* brush, int dancer,
                      double beat, float x, float y, float height) {
    const Clip clips[]{windowDance,stage,studio};
    ComPtr<ID2D1Factory> factory;
    target->GetFactory(&factory);
    D2D1::Matrix3x2F original;
    target->GetTransform(&original);
    float factor=height/540;
    target->SetTransform(D2D1::Matrix3x2F::Scale(factor,factor)*
                         D2D1::Matrix3x2F::Translation(x-180*factor,y-height*.5f)*original);
    silhouette(factory.Get(),target,brush,clips[dancer],beat,0);
    target->SetTransform(original);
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
    D3D11_TEXTURE2D_DESC td{};
    td.Width=960;
    td.Height=540;
    td.MipLevels=td.ArraySize=td.SampleDesc.Count=1;
    td.Format=DXGI_FORMAT_B8G8R8A8_UNORM;
    td.BindFlags=D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
    ComPtr<ID3D11Texture2D> texture;
    checkHR(device->CreateTexture2D(&td,nullptr,&texture));
    checkHR(device->CreateShaderResourceView(texture.Get(),nullptr,&figure));
    ComPtr<IDXGISurface> surface;
    checkHR(texture.As(&surface));
    auto props=D2D1::RenderTargetProperties(D2D1_RENDER_TARGET_TYPE_DEFAULT,
        D2D1::PixelFormat(td.Format,D2D1_ALPHA_MODE_PREMULTIPLIED),96,96);
    checkHR(drawing->CreateDxgiSurfaceRenderTarget(surface.Get(),props,&stencil));
    checkHR(stencil->CreateSolidColorBrush(D2D1::ColorF(1,1,1),&ink));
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
    int mode=show.danceOpacity()>0 ? show.danceMode() : 0;
    cb.danceOpacity=show.danceOpacity();
    cb.danceBlur=show.danceBlur();
    cb.tileScale=float(show.cast.tileScale());
    cb.ripple=float(show.cast.ripple);
    cb.danceLight=show.danceLight();
    cb.dancers = float(mode);
    if (mode) {
        stencil->BeginDraw();
        stencil->Clear(D2D1::ColorF(0,0,0,0));
        const auto& fx=show.danceFX;
        const auto& cast=show.cast;
        const Clip clips[]{windowDance,stage,studio};
        float strength=show.danceStrength(), trail=show.danceTrail();
        float amount=std::min(1.f,.32f+show.sensitivity*(.57f*d.intensity+.46f*d.burst));
        auto smooth=[](float v){return v*v*(3-2*v);};
        auto ease=[&](float v){return smooth(std::clamp(v,0.f,1.f));};
        float follow=mode==3 ? ease(cast.tileSync) : ease(std::min((8-cast.together)/.45f,cast.together/.72f));
        int leader=mode==3 ? cast.solo : cast.leader;
        bool overlap=strength>0 && cast.together<=7 && cast.together>1;
        float fan=overlap ? 1.f : 0.f;
        auto draw = [&](Clip clip,float x,float y,float scale, double lag, int layer,float alpha,int id=-1,int slot=0) {
            auto transform=D2D1::Matrix3x2F::Scale(scale,scale)*D2D1::Matrix3x2F::Translation(x,y);
            if (mode==3) {
                float left=320.f*(slot%3), top=270.f*(slot/3);
                stencil->SetTransform(D2D1::Matrix3x2F::Identity());
                stencil->PushAxisAlignedClip({left,top,left+320,top+270},D2D1_ANTIALIAS_MODE_ALIASED);
                transform=transform*D2D1::Matrix3x2F::Scale(1.f/3,.5f)*D2D1::Matrix3x2F::Translation(left,top);
            }
            stencil->SetTransform(transform);
            // Premultiplied mask channels carry the lead, Solo echo and trails.
            ink->SetColor(D2D1::ColorF(layer==0 ? 1.f : 0.f,layer==1 ? 1.f : 0.f,
                                      layer==2 ? 1.f : 0.f,alpha));
            double beat=(strength>0 && show.motion>0 ? fx.sample(show.danceBeat,lag) : show.danceBeat)-slot*.1*(1-follow);
            double wave=.62*std::sin(beat*2.09+show.time*.16)+.38*std::sin(beat*3.14159265+show.time*.22);
            if (id>=0 && id!=leader && follow>0) {
                if (follow<1) {
                    ink->SetOpacity(1-follow);
                    silhouette(drawing.Get(),stencil.Get(),ink.Get(),clip,beat,amount*float(wave));
                }
                ink->SetOpacity(follow);
                unison(drawing.Get(),stencil.Get(),ink.Get(),id,leader,beat,amount*float(wave)*6,follow,fan,fx);
                ink->SetOpacity(1);
            } else if ((mode==3 || id<0) && cast.morph>0 && strength>0) {
                int from=mode==3 ? cast.tileDancer(slot,true) : cast.previous;
                morphPose(drawing.Get(),stencil.Get(),ink.Get(),clips[from],clip,beat,smooth(1-cast.morph/.42f));
            } else {
                silhouette(drawing.Get(),stencil.Get(),ink.Get(),clip,beat,amount*float(wave));
            }
            if (mode==3) stencil->PopAxisAlignedClip();
        };
        bool group=mode==4 || mode==5;
        int solo=mode==2 ? 2 : show.cast.solo;
        bool useStage=mode!=3 && solo==1 && cast.morph<=0;
        float ratio=float(target.w)/float(target.h);
        if (mode==3) ratio*=2.f/std::clamp(std::round(1.55f*ratio),1.f,8.f);
        if (mode==2 && (show.mirror.current==1 || (show.mirror.blend<1 && show.mirror.from==1))) ratio*=.5f;
        float zoom=std::clamp((540*ratio-40)/(useStage ? 384.f : 414.f),1.f,useStage ? 1.56f : 1.44f);
        float x=480-180*zoom, y=(zoom-1)*(useStage ? -172.f : -72.f);
        auto formation = [&](double lag,int layer,float alpha) {
            if (mode==3) {
                for (int slot=0;slot<6;++slot) {
                    int id=cast.tileDancer(slot);
                    draw(clips[id],x,y,zoom,lag,layer,alpha,id,slot);
                }
            } else if (group) {
                for (int id=0;id<3;++id) {
                    int lane=(id+cast.rotation)%3;
                    float back=strength>0 ? 0.f : std::min(1.f,cast.crossing+(cast.crossing>0 ? float(lag) : 0.f));
                    float travel=smooth(back);
                    float position=lane+(((lane+2)%3)-lane)*travel;
                    float depth=4*travel*(1-travel);
                    float shrink=id==cast.leader ? 0.f : id==2 ? .12f : .05f;
                    float scale=1-(1-fan)*(follow*shrink+depth*(lane==0 ? .22f : .06f));
                    float center=184+296*position;
                    if (id==2) center=std::clamp(center,212.f,746.f);
                    if (id==0) center=std::max(208.f,center);
                    float foot=id==0 ? 508.f : 514.f, leadFoot=cast.leader==0 ? 508.f : 514.f;
                    draw(clips[id],(overlap ? 480.f : center)-180*scale,514-(overlap ? leadFoot : foot)*scale,scale,lag,layer,alpha,id);
                }
            } else {
                draw(clips[solo],x,y,zoom,lag,layer,alpha);
            }
        };
        if (group && strength>0) {
            stencil->SetTransform(D2D1::Matrix3x2F::Identity());
            for (int i=0;i<3;++i) {
                float t=(7.36f-cast.together-i*.08f)/.58f;
                if (t<=0 || t>=1) continue;
                float radius=485*(1-ease(t))+18;
                float alpha=std::min(1.f,strength)*std::sin(3.14159265f*t)*(.8f-.2f*i);
                ink->SetColor(D2D1::ColorF(0.f,0.f,1.f,alpha));
                stencil->DrawEllipse(D2D1::Ellipse({480,235},radius,radius*.56f),ink.Get(),3.f+i*3);
            }
            if (cast.together>0 && cast.together<=1) {
                float age=1-cast.together;
                float power=std::min(1.f,strength*(.55f+.45f*show.glow))*(1-age);
                float front=18+560*age*(2-age);
                auto light=[&](float opacity) {
                    ink->SetColor(D2D1::ColorF(0.f,1.f,0.f,power*opacity));
                };
                for (int i=1;i<=48;++i) {
                    light(.085f*(1-i/52.f));
                    float r=(155+front*.73f)*i/48;
                    stencil->FillEllipse(D2D1::Ellipse({480,235},r,r),ink.Get());
                }
                for (int i=0;i<36;++i) {
                    float angle=i*2.39996f, end=front*(.76f+.24f*std::sin(i*13.7f));
                    float start=end*(.23f+.65f*age);
                    float dx=std::cos(angle), dy=std::sin(angle);
                    light(.9f-.15f*(i%4));
                    stencil->DrawLine({480+start*dx,235+start*dy},{480+end*dx,235+end*dy},ink.Get(),1.f+i%3);
                }
                for (int i=0;i<3;++i) {
                    float t=age-i*.09f;
                    if (t<0) continue;
                    float r=18+560*t*(2-t);
                    light(1-.24f*i);
                    stencil->DrawEllipse(D2D1::Ellipse({480,235},r,r*.56f),ink.Get(),3.f+3*i);
                }
            }
        }
        if (trail>.12f) formation(.34,2,.34f*trail);
        if (trail>.04f) formation(.16,2,.64f*trail);
        if (mode==1 && strength>0) draw(clips[solo],x+9,y-9,zoom,.24,1,std::min(1.f,strength*show.glow));
        formation(0,0,1);
        checkHR(stencil->EndDraw());
    }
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
    ctx->PSSetShaderResources(2,1,figure.GetAddressOf());
    pass(target, lights, finish, false, &bloom[0]);
    ID3D11ShaderResourceView* empty=nullptr;
    ctx->PSSetShaderResources(2,1,&empty);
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
