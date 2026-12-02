# Writes perf/jmeter/upcomer.jmx, the load test plan, so the plan is reviewed as this short file instead of as XML.
#   python perf/jmeter/build.py
from pathlib import Path
from xml.dom.minidom import parseString
from xml.sax.saxutils import escape as e


def sp(name, value):
    return f'<stringProp name="{name}">{e(value)}</stringProp>'


def bp(name, value):
    return f'<boolProp name="{name}">{"true" if value else "false"}</boolProp>'


def arguments(pairs):
    items = "".join(
        f'<elementProp name="{e(k)}" elementType="HTTPArgument">{bp("HTTPArgument.always_encode", False)}{sp("Argument.value", v)}'
        f'{sp("Argument.metadata", "=")}{bp("HTTPArgument.use_equals", True)}{sp("Argument.name", k)}</elementProp>'
        for k, v in pairs)
    return ('<elementProp name="HTTPsampler.Arguments" elementType="Arguments" guiclass="HTTPArgumentsPanel" testclass="Arguments" '
            f'testname="Arguments"><collectionProp name="Arguments.arguments">{items}</collectionProp></elementProp>')


def sampler(label, path, method="GET", pairs=(), children=""):
    return (f'<HTTPSamplerProxy guiclass="HttpTestSampleGui" testclass="HTTPSamplerProxy" testname="{e(label)}">{arguments(pairs)}'
            f'{sp("HTTPSampler.path", path)}{sp("HTTPSampler.method", method)}{bp("HTTPSampler.follow_redirects", False)}'
            f'{bp("HTTPSampler.auto_redirects", False)}{bp("HTTPSampler.use_keepalive", True)}{bp("HTTPSampler.DO_MULTIPART_POST", method == "POST")}'
            f'</HTTPSamplerProxy><hashTree>{children}</hashTree>')


def contains(label, text, field="Assertion.response_data"):
    return (f'<ResponseAssertion guiclass="AssertionGui" testclass="ResponseAssertion" testname="{e(label)}">'
            f'<collectionProp name="Asserion.test_strings">{sp("0", text)}</collectionProp>{sp("Assertion.custom_message", "")}'
            f'{sp("Assertion.test_field", field)}{bp("Assertion.assume_success", False)}<intProp name="Assertion.test_type">16</intProp>'
            '</ResponseAssertion><hashTree/>')


def status(code):
    return contains(f"Status {code}", code, "Assertion.response_code")


def extract(name, pattern):
    return (f'<RegexExtractor guiclass="RegexExtractorGui" testclass="RegexExtractor" testname="Find {name}">{sp("RegexExtractor.useHeaders", "false")}'
            f'{sp("RegexExtractor.refname", name)}{sp("RegexExtractor.regex", pattern)}{sp("RegexExtractor.template", "$1$")}'
            f'{sp("RegexExtractor.default", "NOT_FOUND")}{sp("RegexExtractor.match_number", "1")}</RegexExtractor><hashTree/>')


# An HTML selector rather than a regex: Java's regex recurses once per character of a repeated group and overflowed on the
# exam page, which silently ended the thread.
def select(name, css, attribute):
    return (f'<HtmlExtractor guiclass="HtmlExtractorGui" testclass="HtmlExtractor" testname="Find {name}">{sp("HtmlExtractor.refname", name)}'
            f'{sp("HtmlExtractor.expr", css)}{sp("HtmlExtractor.attribute", attribute)}{sp("HtmlExtractor.default", "NOT_FOUND")}'
            f'{bp("HtmlExtractor.default_empty_value", False)}{sp("HtmlExtractor.match_number", "1")}{sp("HtmlExtractor.extractor_impl", "JSOUP")}'
            '</HtmlExtractor><hashTree/>')


def headers(pairs, label):
    items = "".join(f'<elementProp name="" elementType="Header">{sp("Header.name", k)}{sp("Header.value", v)}</elementProp>' for k, v in pairs)
    return f'<HeaderManager guiclass="HeaderPanel" testclass="HeaderManager" testname="{label}"><collectionProp name="HeaderManager.headers">{items}</collectionProp></HeaderManager><hashTree/>'


COURSE = "${course}"
EXAM = "/courses/${course}/mock-exams/${user}-mock"
ACTION = r'name="(\$ACTION_ID_[0-9a-f]+)"'


def page(label, path, text):
    return sampler(f"page: {label}", path, children=status("200") + contains(f"Shows {text}", text))


# The password is read from the environment by Groovy, so it is never a JMeter property and never in jmeter.log.
LOG_IN = (
    sampler("login: open", "/login", children=status("200") + extract("loginAction", ACTION))
    + sampler("login: submit", "/login", "POST", [("${loginAction}", ""), ("email", "${user}@perf.upcomer.test"),
                                                   ("password", "${__groovy(System.getenv('PERF_STUDENT_PASSWORD'),)}")],
              children=status("303") + contains("Goes to My Courses", "/my-courses", "Assertion.response_headers")))

VISIT = (
    page("catalog search", "/?q=${code}", "${code}")
    + page("course", f"/courses/{COURSE}", "${code}")
    + page("previous exams", f"/courses/{COURSE}/exams", "Previous Exams")
    + page("question bank", f"/courses/{COURSE}/questions", "Question Bank")
    + page("ordered exam", f"/courses/{COURSE}/exam", "Upcomer Exam")
    + page("advice", f"/courses/{COURSE}/advice", "${code}")
    + page("my courses", "/my-courses", "${code}")
    + sampler("page: mock exam", EXAM, children=status("200") + contains("Shows the exam", "Save progress")
              + select("saveAction", "form:has(button[value=save]) input[name^=$ACTION_ID_]", "name"))
    # A plain form post, as without JavaScript.
    + sampler("save: mock exam form", EXAM, "POST", [("${saveAction}", ""), ("courseId", COURSE), ("mockExamId", "${user}-mock"),
                                                     ("intent", "save"), ("answer_${user}-q1", "Load test answer ${__time(,)}")],
              children=status("303") + contains("Saved", "saved=1", "Assertion.response_headers"))
    # The countdown's autosave, as the browser sends it: the action ID in a header and the form in React's encoding (React 19
    # names the form's fields _1_<name> and the argument list 0=["$K1"]).
    + '<IfController guiclass="IfControllerPanel" testclass="IfController" testname="When the autosave action was found">'
    + sp("IfController.condition", '${__groovy(props.get("autosave") ? true : false,)}') + bp("IfController.evaluateAll", False)
    + bp("IfController.useExpression", True) + '</IfController><hashTree>'
    + sampler("save: autosave", EXAM, "POST", [("_1_courseId", COURSE), ("_1_mockExamId", "${user}-mock"), ("_1_intent", "save"),
                                               ("_1_answer_${user}-q2", "Autosaved ${__time(,)}"), ("0", '["$K1"]')],
              children=headers([("Next-Action", "${__P(autosave,)}"), ("Accept", "text/x-component")], "Server action headers")
              + status("200") + contains("Saved", '"ok":true'))
    + '</hashTree>')

# At the thread group's level, so JMeter pauses before every request, not once per loop: a student reads each page.
THINK = ('<GaussianRandomTimer guiclass="GaussianRandomTimerGui" testclass="GaussianRandomTimer" testname="Think time">'
         f'{sp("ConstantTimer.delay", "${__P(think,3000)}")}{sp("RandomTimer.range", "1000")}</GaussianRandomTimer><hashTree/>')

# Thread N is student perf-00N, counted from the property `first` (default 1), so runners that share a step play different
# students. perf:seed makes PERF_SEED_USERS of them, so a step can have at most that many.
STUDENT = ('<JSR223PreProcessor guiclass="TestBeanGUI" testclass="JSR223PreProcessor" testname="This student">' + sp("scriptLanguage", "groovy")
           + sp("cacheKey", "true") + sp("script", 'vars.put("user", String.format("perf-%03d", ctx.getThreadNum() + Integer.parseInt(props.get("first") ?: "1"))); '
                                         'vars.put("course", props.get("course") ?: "course-eece350"); vars.put("code", props.get("code") ?: "EECE350")')
           + '</JSR223PreProcessor><hashTree/>')

ONCE = f'<OnceOnlyController guiclass="OnceOnlyControllerGui" testclass="OnceOnlyController" testname="Log in once"/><hashTree>{LOG_IN}</hashTree>'

THREADS = ('<ThreadGroup guiclass="ThreadGroupGui" testclass="ThreadGroup" testname="Students">' + sp("ThreadGroup.on_sample_error", "continue")
           + '<elementProp name="ThreadGroup.main_controller" elementType="LoopController" guiclass="LoopControlPanel" testclass="LoopController">'
           + bp("LoopController.continue_forever", False) + '<intProp name="LoopController.loops">-1</intProp></elementProp>'
           + sp("ThreadGroup.num_threads", "${__P(users,1)}") + sp("ThreadGroup.ramp_time", "${__P(rampup,1)}") + bp("ThreadGroup.scheduler", True)
           + sp("ThreadGroup.duration", "${__P(duration,30)}") + sp("ThreadGroup.delay", "0") + bp("ThreadGroup.same_user_on_next_iteration", True)
           + f'</ThreadGroup><hashTree>{STUDENT}{ONCE}{VISIT}{THINK}</hashTree>')

DEFAULTS = ('<ConfigTestElement guiclass="HttpDefaultsGui" testclass="ConfigTestElement" testname="HTTP defaults">'
            '<elementProp name="HTTPsampler.Arguments" elementType="Arguments" guiclass="HTTPArgumentsPanel" testclass="Arguments">'
            '<collectionProp name="Arguments.arguments"/></elementProp>' + sp("HTTPSampler.domain", "${__P(host,)}") + sp("HTTPSampler.port", "443")
            + sp("HTTPSampler.protocol", "https") + sp("HTTPSampler.connect_timeout", "10000") + sp("HTTPSampler.response_timeout", "15000")
            + sp("HTTPSampler.implementation", "HttpClient4") + '</ConfigTestElement><hashTree/>')

COOKIES = ('<CookieManager guiclass="CookiePanel" testclass="CookieManager" testname="Cookies"><collectionProp name="CookieManager.cookies"/>'
           + bp("CookieManager.clearEachIteration", False) + '</CookieManager><hashTree/>')

BROWSER = headers([("Accept-Encoding", "gzip, br"), ("User-Agent", "upcomer-perf-load-test"), ("Origin", "https://${__P(host,)}")], "Browser headers")

PLAN = ('<?xml version="1.0" encoding="UTF-8"?>\n<!--\n'
        '  Upcomer load test (Task 4). Written by perf/jmeter/build.py; do not edit by hand. Run by perf/load.ts on a GitHub Actions\n'
        '  runner against the perf environment only. Each virtual student logs in once (perf-NNN, made by npm run perf:seed), then\n'
        '  loops: catalog search, course pages, question bank, advice, My Courses, their mock exam, a "Save progress" form and an\n'
        '  autosave, pausing about think ms before each request. Every page checks its status and its content. Properties: host, users, first, rampup, duration, think,\n'
        '  autosave (the action ID perf/load.ts finds), course, code. The password comes from PERF_STUDENT_PASSWORD in the environment.\n-->\n'
        '<jmeterTestPlan version="1.2" properties="5.0" jmeter="5.6.3"><hashTree>'
        '<TestPlan guiclass="TestPlanGui" testclass="TestPlan" testname="Upcomer students">' + bp("TestPlan.functional_mode", False)
        + bp("TestPlan.serialize_threadgroups", False) + '<elementProp name="TestPlan.user_defined_variables" elementType="Arguments" '
        'guiclass="ArgumentsPanel" testclass="Arguments"><collectionProp name="Arguments.arguments"/></elementProp></TestPlan>'
        f'<hashTree>{DEFAULTS}{BROWSER}{COOKIES}{THREADS}</hashTree></hashTree></jmeterTestPlan>\n')

parseString(PLAN.encode())
Path(__file__).with_name("upcomer.jmx").write_text(PLAN, encoding="utf-8", newline="\n")
print(f"perf/jmeter/upcomer.jmx: {len(PLAN)} characters")
