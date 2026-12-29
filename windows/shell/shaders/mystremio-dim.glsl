//!PARAM mystremio_dim
//!DESC Linear picture dim (1 = full, 0 = black)
//!TYPE float
//!MINIMUM 0.0
//!MAXIMUM 1.0
1.0

//!PARAM mystremio_brightness
//!DESC Brightness offset
//!TYPE float
//!MINIMUM -1.0
//!MAXIMUM 1.0
0.0

//!PARAM mystremio_contrast
//!DESC Contrast factor
//!TYPE float
//!MINIMUM 0.0
//!MAXIMUM 2.0
1.0

//!PARAM mystremio_gamma
//!DESC Gamma
//!TYPE float
//!MINIMUM 0.1
//!MAXIMUM 2.0
1.0

//!PARAM mystremio_saturation
//!DESC Saturation factor
//!TYPE float
//!MINIMUM 0.0
//!MAXIMUM 2.0
1.0

//!HOOK MAIN
//!BIND HOOKED
//!DESC MyStremio picture settings

vec4 hook() {
    vec4 color = HOOKED_tex(HOOKED_pos);
    float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 c = mix(vec3(luma), color.rgb, mystremio_saturation);
    c = (c - 0.5) * mystremio_contrast + 0.5 + mystremio_brightness;
    c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / mystremio_gamma));
    color.rgb = c * mystremio_dim;
    return color;
}
