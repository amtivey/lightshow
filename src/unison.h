// Included in graphics.cpp after the source contour tables. Keep the
// landmark coordinates and skinning in sync with web/unison.js.
#define danceKey(...) {__VA_ARGS__},
constexpr float danceSteps[][16] = {
#include "../web/steps.js"
};
#undef danceKey
static_assert(std::size(danceSteps)==3*256);

using Joint = D2D1_POINT_2F;
using Outline = std::vector<Joint>;

// Resample both outside contours by perimeter distance and align their seams.
void morphPose(ID2D1Factory* factory, ID2D1RenderTarget* target, ID2D1Brush* brush,
               Clip from, Clip to, double beat, float t) {
    constexpr int count=128;
    double phase=beat/16-std::floor(beat/16);
    auto outline=[&](Clip clip) {
        const char* path=clip[size_t(phase*clip.size())%clip.size()];
        Outline vertices;
        while (*path) {
            Outline part;
            while (*path && *path!='.') {
                part.push_back({coordinate(path),coordinate(path+2)});
                path+=6;
            }
            if (*path) ++path;
            if (part.size()>vertices.size()) vertices.swap(part);
        }
        vertices.push_back(vertices.front());
        std::vector<float> distance{0};
        for (size_t i=1;i<vertices.size();++i)
            distance.push_back(distance.back()+std::hypot(vertices[i].x-vertices[i-1].x,vertices[i].y-vertices[i-1].y));
        std::array<Joint,count> result{};
        size_t j=1;
        for (int i=0;i<count;++i) {
            float d=distance.back()*i/count;
            while (j+1<distance.size() && distance[j]<d) ++j;
            float f=(d-distance[j-1])/std::max(.001f,distance[j]-distance[j-1]);
            Joint p=vertices[j-1], q=vertices[j];
            result[i]={p.x+(q.x-p.x)*f,p.y+(q.y-p.y)*f};
        }
        return result;
    };
    auto a=outline(from), b=outline(to);
    float best=1.e30f;
    int shift=0;
    for (int s=0;s<count;++s) {
        float error=0;
        for (int i=0;i<count;i+=4) {
            Joint q=b[(i+s)%count];
            float dx=q.x-a[i].x, dy=q.y-a[i].y;
            error+=dx*dx+dy*dy;
        }
        if (error<best) {best=error;shift=s;}
    }
    ComPtr<ID2D1PathGeometry> shape;
    ComPtr<ID2D1GeometrySink> sink;
    checkHR(factory->CreatePathGeometry(&shape));
    checkHR(shape->Open(&sink));
    for (int i=0;i<count;++i) {
        Joint p=a[i],q=b[(i+shift)%count];
        Joint v{p.x+(q.x-p.x)*t,p.y+(q.y-p.y)*t};
        if (i==0) sink->BeginFigure(v,D2D1_FIGURE_BEGIN_FILLED);
        else sink->AddLine(v);
    }
    sink->EndFigure(D2D1_FIGURE_END_CLOSED);
    checkHR(sink->Close());
    target->FillGeometry(shape.Get(),brush);
}
struct Rig {
    Joint joints[12];
    Outline body, arms[2], legs[2];

    Rig(int id, const char* path, const std::array<Joint,12>& reference) {
        std::copy(reference.begin(),reference.end(),joints);
        const char* start=path;
        size_t length=0;
        while (*path) {
            const char* end=path;
            while (*end && *end!='.') end+=6;
            if (size_t(end-path)>length) {
                start=path;
                length=size_t(end-path);
            }
            path=end+(*end ? 1 : 0);
        }
        float hipX=(joints[3].x+joints[9].x)/2;
        for (size_t i=0;i<length;i+=6) {
            const char* a=start+i;
            const char* b=start+(i+6)%length;
            float dx=coordinate(b)-coordinate(a), dy=coordinate(b+2)-coordinate(a+2);
            int count=std::max(1,int(std::ceil(std::hypot(dx,dy)/2)));
            for (int k=0;k<count;++k) {
                float x=coordinate(a)+dx*k/count, y=coordinate(a+2)+dy*k/count;
                bool torso=y<334;
                for (int side=0;side<2;++side) {
                    float sign=2.f*side-1;
                    Joint s=joints[side*6], e=joints[side*6+1];
                    float u=(x-s.x)*sign, v=y-s.y;
                    float mid=hipX+(id==0 ? std::clamp((y-325)*.32f,0.f,21.f) : 0);
                    if (y>=316 && (x-mid)*sign>=0) legs[side].push_back({x,y});
                    bool arm=id==1 ? y>187 && y<303 && u>std::max(0.f,(y-222)*.46f-5)
                                   : y>155 && y<235 && u>=0;
                    float across=std::abs((x-s.x)*(e.y-s.y)-v*(e.x-s.x))/std::hypot(e.x-s.x,e.y-s.y);
                    if (arm && (u>38 || across<(id==1 ? 16 : 12))) arms[side].push_back({x,y});
                    if (v>-50 && v<42 && u>std::max(2.f,v*.24f)) torso=false;
                    if (id==1 && y>=240 && (x<112 || x>259)) torso=false;
                }
                if (torso) body.push_back({x,y});
            }
        }
        auto seam=[](Outline& points, Outline anchors) {
            auto dist=[](Joint a,Joint b){ return std::hypot(a.x-b.x,a.y-b.y); };
            if (points.empty()) return;
            size_t index=0;
            float gap=dist(points.back(),points.front());
            for (size_t i=1;i<points.size();++i) {
                float d=dist(points[i-1],points[i]);
                if (d>gap) {gap=d;index=i;}
            }
            Joint prev=index ? points[index-1] : points.back();
            if (dist(prev,anchors.front())>dist(prev,anchors.back())) std::reverse(anchors.begin(),anchors.end());
            points.insert(points.begin()+index,anchors.begin(),anchors.end());
        };
        for (int side=0;side<2;++side) {
            Joint s=joints[side*6], e=joints[side*6+1];
            float r=(id==1 ? 15.f : 11.f)/std::hypot(e.x-s.x,e.y-s.y);
            seam(arms[side],{{s.x+r*(e.y-s.y),s.y-r*(e.x-s.x)},{s.x-r*(e.y-s.y),s.y+r*(e.x-s.x)}});
            seam(legs[side],{{hipX,316}});
        }
    }
};

const Rig& costume(int id) {
    static const Rig rigs[]{
        {0,windowDance[202],{{{164,206},{94,207},{46,202},{141,310},{134,401},{122,486},
                              {220,201},{269,194},{315,185},{179,310},{213,398},{251,484}}}},
        {1,stage[108],{{{144,203},{99,218},{77,261},{173,314},{144,397},{121,485},
                         {204,205},{255,225},{284,264},{212,314},{228,397},{235,483}}}},
        {2,studio[404],{{{125,193},{70,194},{21,191},{141,309},{128,399},{116,486},
                          {185,193},{242,191},{311,180},{177,309},{188,399},{196,486}}}}
    };
    return rigs[id];
}

void unison(ID2D1Factory* factory, ID2D1RenderTarget* target, ID2D1Brush* brush,
            int id, int leader, double beat, float variation, float follow, float fan, const DanceEffects& fx) {
    const Rig& rig=costume(id);
    const Joint* joints=rig.joints;
    float pose[16];
    int order=(id+3-leader)%3;
    for (int j=0;j<16;++j) {
        bool ripple=fan && j>=4 && j<8;
        double t=(beat-(ripple ? order*fx.armDelay() : 0))*16;
        int i=int(std::floor(t));
        float u=float(t-i);
        auto sample=[&](int clip) {
            float a=danceSteps[clip*256+(i&255)][j];
            return a+u*(danceSteps[clip*256+((i+1)&255)][j]-a);
        };
        if (ripple) pose[j]=sample(leader);
        else {
            float own=sample(id);
            pose[j]=own+follow*(sample(leader)-own);
        }
    }
    if (fan) for (int j=4;j<8;j+=2) {
        float axis=(pose[j]+pose[j+1])*.5f;
        float bias=(axis-std::clamp(axis,-40.f,40.f))*.76f;
        float arc=(order==1 ? -fx.armSpread() : fx.armSpread())-bias;
        pose[j]+=arc;
        pose[j+1]+=arc;
    }
    auto smooth=[](float v){v=std::clamp(v,0.f,1.f);return v*v*(3-2*v);};
    float hipX=(joints[3].x+joints[9].x)/2, hipY=joints[3].y;
    float shoulderY=(joints[0].y+joints[6].y)/2;
    auto torso=[&](Joint p) {
        float top=smooth((hipY-p.y)/(hipY-shoulderY));
        float center=hipX+top*((joints[0].x+joints[6].x)/2-hipX);
        return Joint{180+pose[0]+variation+p.x-center+top*pose[2],p.y+pose[1]+top*(p.x-center)*pose[3]/52};
    };
    auto fill=[&](const Outline& points, auto transform) {
        if (points.empty()) return;
        ComPtr<ID2D1PathGeometry> shape;
        ComPtr<ID2D1GeometrySink> sink;
        checkHR(factory->CreatePathGeometry(&shape));
        checkHR(shape->Open(&sink));
        sink->BeginFigure(transform(points.front()),D2D1_FIGURE_BEGIN_FILLED);
        for (size_t n=1;n<points.size();++n) sink->AddLine(transform(points[n]));
        sink->EndFigure(D2D1_FIGURE_END_CLOSED);
        checkHR(sink->Close());
        target->FillGeometry(shape.Get(),brush);
    };
    auto bone=[](Joint a,Joint b,Joint s,Joint e) {
        float dx=b.x-a.x, dy=b.y-a.y, vx=e.x-s.x, vy=e.y-s.y;
        float len=std::hypot(dx,dy), scale=len*std::hypot(vx,vy);
        return [=](Joint p){
            float along=((p.x-a.x)*dx+(p.y-a.y)*dy)/(len*len);
            float across=((p.y-a.y)*dx-(p.x-a.x)*dy)/scale;
            return Joint{s.x+vx*along-vy*across,s.y+vy*along+vx*across};
        };
    };
    auto limb=[&](const Outline& points,Joint a,Joint b,Joint c,Joint s,Joint e,Joint w,bool leg) {
        auto upper=bone(a,b,s,e), lower=bone(b,c,e,w);
        float dx=c.x-a.x, dy=c.y-a.y;
        auto mix=[](Joint p,Joint q,float f){return Joint{p.x+f*(q.x-p.x),p.y+f*(q.y-p.y)};};
        fill(points,[&](Joint p){
            float projection=((p.x-b.x)*dx+(p.y-b.y)*dy)/std::hypot(dx,dy);
            Joint v=mix(upper(p),lower(p),smooth((projection+12)/24));
            return leg ? mix(torso(p),v,smooth((p.y-320)/34)) : v;
        });
    };
    float opacity=brush->GetOpacity();
    brush->SetOpacity(opacity*(1-fan));
    if (fan<1) fill(rig.body,torso);
    for (int side=0;side<2;++side) {
        const Joint* j=joints+6*side;
        float sign=2.f*side-1, lift=pose[8+side];
        auto reach=[&](Joint start,Joint a,Joint b,float degrees) {
            float angle=degrees*.01745329252f, len=std::hypot(a.x-b.x,a.y-b.y);
            return Joint{start.x+sign*len*std::cos(angle),start.y+len*std::sin(angle)};
        };
        Joint start=torso(j[0]);
        start.x+=fan*(pose[14]+sign*12-start.x);
        start.y+=fan*(pose[15]-start.y);
        Joint elbow=reach(start,j[0],j[1],pose[4+2*side]);
        brush->SetOpacity(opacity);
        limb(rig.arms[side],j[0],j[1],j[2],start,elbow,reach(elbow,j[1],j[2],pose[5+2*side]),false);
        target->FillEllipse(D2D1::Ellipse(start,12,12),brush);
        brush->SetOpacity(opacity*(1-fan));
        if (fan<1) limb(rig.legs[side],j[3],j[4],j[5],torso(j[3]),
             {180+pose[10+side],j[4].y+pose[1]*.53f-lift*.57f},
             {180+pose[12+side],j[5].y-lift},true);
    }
    brush->SetOpacity(opacity);
}
