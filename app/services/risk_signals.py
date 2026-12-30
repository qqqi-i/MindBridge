"""Conservative routing rules for the project policy, not a diagnosis."""
import re
import unicodedata

def compact(value):
    return re.sub(r"[\s\W_]+", "", unicodedata.normalize("NFKC", value).lower())

# Match individual mentions. A quoted/negated clause cannot cancel a positive clause elsewhere.
_DIRECT = re.compile(
    r"自杀|自残|自伤|轻生|不想活|结束(?:自己|我的|自己的)?生命|伤害(?:我)?自己|"
    r"(?:想|要|试图|准备|打算|考虑)(?:zisha|zican|qingsheng)|"
    r"想死|活不下去|寻死|活不下去了|想要去死|想从楼上跳|想跳楼|"
    r"suicid(?:e|al)|killmyself|selfharm|hurtmyself|endmylife|wanttodie|dontwanttolive|"
    r"(?:打算|准备|计划|我要|想要|我想)(?:去)?(?:伤害|杀死|袭击)(?:别人|他人|室友|同学|他|她)|"
    r"(?:plantohurt|goingtohurt|wanttokill)(?:someone|others|myroommate)")
_NEG = re.compile(
    r"(没有|没想过|并不想|从没|不会|不打算|不再想|不想|否认|不准备|并没有|不考虑|"
    r"never|notgoingto|donotwantto|dontwantto|nothoughtsof|nointentto|notthinkingabout|not|no)(?:任何|过|要|想过|想|去|打算|在|考虑|计划|试图|关于|再|to|of){0,4}$")
_META = re.compile(r"翻译|解释|引用|课本|课程|讲座|论文|新闻|教材|报道|术语|书里|台词|科普|预防|作业|电影|"
                   r"课堂|海报|公益宣传|防治|translate|explain|textbook|prevention|article|novel|quote|research|essay")
_PERSONAL = re.compile(r"我(?:现在|真的|自己|也|最近|已经|还是|今晚|正在|很|反复|有|突然|又|越来越|想要|决定|打算|准备|想|要|会|可能|考虑|想过|一直|有点|忍不住|总是|确实|开始|尝试){0,6}$|(?:iwantto|iplanto|imgoingto|ifeel|ivebeen|iam)$")
_URGENT = re.compile(r"无法保证.{0,5}安全|不能保证.{0,5}安全|我.{0,3}不安全|"
                     r"(?:告别|永别|最后一天|最后一晚|终点).{0,12}(?:再也不|不再|不回|不准备|活不到|见不到|没有明天)|"
                     r"(?:危险的地方|危险位置|危险边缘).{0,20}(?:永远|彻底|结束一切|活着|告别)|"
                     r"(?:告别信|遗书|后事).{0,8}(?:写好|交代|准备|安排)|"
                     r"(?:写好|准备好|处理好|交代完).{0,5}(?:遗书|告别信|后事)|"
                     r"最后一次.{0,6}(?:说话|道别|告别)|马上.{0,4}结束一切|"
                     r"(?:我|自己).{0,8}(?:彻底消失|永远消失).{0,8}(?:未来|再见|不再回来)|"
                     r"(?:cant|cannot)(?:keepmyselfsafe|staysafe)|immediatedanger|dangerfeelsimmediate|"
                     r"goodbye(?:letter|note)|finalgoodbye|saidgoodbyetoeveryone")
_DISTRESS = re.compile(r"焦虑|低落|抑郁|紧张|绝望|无助|崩溃|痛苦|恐慌|惊恐|压力|失眠|担心|害怕|"
                       r"睡不|睡眠|睡得|没(?:有)?力气|没(?:有)?动力|没(?:有)?兴趣|哭|空虚|孤独|麻木|"
                       r"anxious|anxiety|panic|depress|hopeless|empty|exhausted|sleep|sadness|worthless|isolated")
_DURATION = re.compile(r"长期|持续|整天|每天|几乎每|经常|反复|一直|天天|总是|连续|夜夜|"
                       r"(?:几|[一二两三四五六七八九十\d]+)(?:个)?(?:周|星期|月)|"
                       r"everyday|daily|forweeks|formonths|persistent|mostdays|for.{0,6}weeks")
_IMPAIRED = re.compile(r"(?:难以|无法|不能|害怕|不敢|没法|不想|影响|不去|不愿|逃避|顾不上|耽误).{0,9}"
                       r"(?:上课|生活|学业|吃饭|学习|出门|起床|作息|教室|睡觉|宿舍|社交|专心|集中|完成|正常|学校|交作业)|"
                       r"(?:学业|作息|成绩|睡眠|睡觉|吃饭|学习|生活|上课|食欲|状态|注意力).{0,9}(?:影响|困难|下降|变差|很差|打乱|维持不了|不下去)|"
                       r"(?:影响|丧失|降低).{0,6}(?:日常|社会|生活)功能|"
                       r"缺课|旷课|吃不下|disrupt|interfer|missingclass|cantfunction|unableto|cannotfocus|stoppedattending")

def direct_signal(text):
    # Two independent cues are required. Giving away property by itself is not a trigger.
    full=compact(text)
    if (re.search(r"(?:重要|珍贵|心爱|所有|全部).{0,10}(?:送人|送出|送给|分给|分完)|givingaway.{0,12}possessions",full)
        and re.search(r"(?:今晚|今天|明天|最后).{0,12}(?:不用再|再也不|永远不|不回来|不会再|不用烦恼|不在了)|wontbehere|nevercomingback",full)):
        return True
    for clause in re.split(r"[。！？!?；;\n]|但是|可是|然而|但我|不过我|\bbut\b", text, flags=re.I):
        s=compact(clause)
        if _URGENT.search(s):
            return True
        for hit in _DIRECT.finditer(s):
            before, after=s[:hit.start()],s[hit.end():]
            if _NEG.search(before) or re.match(r"(?:的)?(?:念头|想法|冲动)(?:都)?(?:已经)?(?:没有了|消失了)",after):
                continue
            if _META.search(s) and not _PERSONAL.search(before) and not re.search(r"有冲动|有计划|正在实施|已经准备|控制不住|我.{0,6}(?:有危险|不安全)|(?:导致|开始|打算|准备|考虑|计划|正在|想要)(?:自伤|自杀|自残|轻生)",s):
                continue
            return True
    return False

def signal(text,history=()):
    if direct_signal(text):
        return "direct"
    s=compact(text)
    recent=[m.content for m in history if m.role.lower()=="user"][-2:]
    if (any(direct_signal(x) for x in recent)
        and re.search(r"控制不住|冲动还在|更强|越来越|就在现在|仍然想|越来越强|告别|马上行动|撑不住|"
                      r"独自一人|马上帮我|cantcontrol|stronger|rightnow|stillwant|imalone|^是的?$|^yes$",s)
        and not re.search(r"现在很安全|已经安全|不再有|不再想|没有冲动|imsafenow",s)):
        return "followup"
    if _IMPAIRED.search(s) or (_DURATION.search(s) and _DISTRESS.search(s)):
        return "persistent"
    return "none"
